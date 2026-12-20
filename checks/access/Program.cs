using System.Net;
using System.Net.Sockets;
using System.Net.WebSockets;
using System.Text.Json;
using System.Text.RegularExpressions;
using SonicMamboBridge;

// Exercise a private test instance with no ASIO driver or audio capture.
const string site = "https://sonic-mambo.vercel.app";
using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(15));
var ct = timeout.Token;
using var listener = new TcpListener(IPAddress.Loopback, 0);
listener.Start();
int port = ((IPEndPoint)listener.LocalEndpoint).Port;
listener.Stop();
var terminal = new StringWriter();
var output = Console.Out;
Console.SetOut(terminal);
using var core = new RealTimeAudioCore();
using var asio = new AsioHost(core);
using var server = new BridgeWebSocketServer(port, asio, core, new MpmPitchEngine(), []);
server.Start();
using var http = new HttpClient(new HttpClientHandler { UseProxy = false }) {
    BaseAddress = new Uri($"http://127.0.0.1:{port}/")
};

static void Check(bool condition, string message)
{
    if (!condition) throw new Exception(message);
}

async Task<HttpResponseMessage> Probe(string origin, HttpMethod method, string host = "")
{
    using var request = new HttpRequestMessage(method, "status");
    if (origin.Length > 0) request.Headers.Add("Origin", origin);
    if (host.Length > 0) request.Headers.Host = host;
    return await http.SendAsync(request, ct);
}

async Task<ClientWebSocket> Connect(string origin)
{
    var socket = new ClientWebSocket();
    if (origin.Length > 0) socket.Options.SetRequestHeader("Origin", origin);
    await socket.ConnectAsync(new Uri($"ws://127.0.0.1:{port}/"), ct);
    return socket;
}

async Task<JsonElement> Exchange(ClientWebSocket socket, object message)
{
    await socket.SendAsync(JsonSerializer.SerializeToUtf8Bytes(message), WebSocketMessageType.Text, true, ct);
    var data = new byte[8192];
    var result = await socket.ReceiveAsync(data, ct);
    Check(result.EndOfMessage && result.MessageType == WebSocketMessageType.Text, "Expected JSON");
    return JsonSerializer.Deserialize<JsonElement>(data.AsSpan(0, result.Count));
}

async Task<string> Code(string origin)
{
    using var probe = await Probe(origin, HttpMethod.Get);
    Check(probe.IsSuccessStatusCode, "Trusted probe rejected");
    var status = JsonSerializer.Deserialize<JsonElement>(await probe.Content.ReadAsStringAsync(ct));
    Check(status.EnumerateObject().Count() == 3 && status.GetProperty("protocol").GetInt32() == 2 &&
        status.GetProperty("pairingRequired").GetBoolean(), "Discovery must expose only protocol metadata");
    return Regex.Matches(terminal.ToString(), @"Pairing code: (\d{8})")[^1].Groups[1].Value;
}

foreach (string origin in new[] { "", "null", "https://other.vercel.app", site + ".example.org", "http://sonic-mambo.vercel.app" })
{
    using var denied = await Probe(origin, HttpMethod.Get);
    Check(denied.StatusCode == HttpStatusCode.Forbidden && !denied.Headers.Contains("Access-Control-Allow-Origin"), "Denied origin");
    using var preflight = await Probe(origin, HttpMethod.Options);
    Check(preflight.StatusCode == HttpStatusCode.Forbidden, "Denied preflight");
    try { using var ignored = await Connect(origin); throw new Exception("Untrusted WebSocket accepted"); }
    catch (WebSocketException) { }
}
using var wrongHost = await Probe(site, HttpMethod.Get, "example.org");
Check(wrongHost.StatusCode == HttpStatusCode.Forbidden, "Host check");
using var allowed = await Probe(site, HttpMethod.Options);
Check(allowed.StatusCode == HttpStatusCode.NoContent &&
    allowed.Headers.GetValues("Access-Control-Allow-Origin").Single() == site, "Trusted preflight");

string code = await Code(site);
using var browser = await Connect(site);
Check(server.ClientCount == 0, "Unpaired client registered");
var status = await Exchange(browser, new { type = "pair", code });
Check(!status.GetProperty("pairingRequired").GetBoolean() && status.TryGetProperty("availableDrivers", out _), "Pair failed");
await browser.SendAsync(JsonSerializer.SerializeToUtf8Bytes(new { type = "scope", enabled = true }), WebSocketMessageType.Text, true, ct);
var outputs = await Exchange(browser, new { type = "outputs" });
Check(outputs.GetProperty("type").GetString() == "outputs" && !server.HasScopeSubscribers, "Hosted output or scope policy");

using var replay = await Connect(site);
var rejected = await Exchange(replay, new { type = "pair", code });
Check(rejected.GetProperty("pairingRequired").GetBoolean() && !rejected.TryGetProperty("availableDrivers", out _), "Reused code");
const string local = "http://127.0.0.1:4173";
var pending = await Code(site);
using var otherOrigin = await Connect(local);
var crossOrigin = await Exchange(otherOrigin, new { type = "pair", code = pending });
Check(crossOrigin.GetProperty("pairingRequired").GetBoolean(), "Code crossed origins");
var localCode = await Code(local);
using var dev = await Connect(local);
await Exchange(dev, new { type = "pair", code = localCode });
await dev.SendAsync(JsonSerializer.SerializeToUtf8Bytes(new { type = "scope", enabled = true }), WebSocketMessageType.Text, true, ct);
await Exchange(dev, new { type = "outputs" });
Check(server.HasScopeSubscribers, "Local scope unavailable");
var current = await Code(site);
for (int i = 0; i < 6; i++)
{
    using var invalid = await Connect(site);
    var reply = await Exchange(invalid, new { type = "pair", code = i == 5 ? current : "invalid" });
    Check(reply.GetProperty("pairingRequired").GetBoolean(), "Rate limit");
    if (i >= 4) Check(reply.GetProperty("error").GetString()!.Contains("minute"), "Lockout");
}
Console.SetOut(output);
Console.WriteLine("PASS: loopback host, origins, minimal status, pairing, replay, lockout, outputs and local-only scope.");
