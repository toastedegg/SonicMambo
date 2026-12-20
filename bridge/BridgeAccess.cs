using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace SonicMamboBridge;

// One grant per socket. Neither HTTP nor a WebSocket upgrade grants device access.
internal sealed class BridgeAccess
{
    internal const string Site = "https://sonic-mambo.vercel.app";
    private readonly object _gate = new();
    private string? _code;
    private string? _origin;
    private long _expires;
    private int _misses;
    private long _lockedUntil;

    public static bool Allows(string origin) =>
        origin == Site || IsDevelopmentOrigin(origin);

    public static bool IsDevelopmentOrigin(string origin)
    {
        if (!Uri.TryCreate(origin, UriKind.Absolute, out var uri)) return false;
        return uri.Scheme is "http" or "https" &&
            uri.Host is "127.0.0.1" or "localhost" or "[::1]" &&
            origin == uri.GetLeftPart(UriPartial.Authority) && uri.UserInfo.Length == 0;
    }

    // Called only on explicit discovery. Refreshes print a new code only after expiry.
    public void RequestCode(string origin)
    {
        lock (_gate)
        {
            long now = Environment.TickCount64;
            if (now < _lockedUntil || (_code != null && _origin == origin && now < _expires)) return;
            _origin = origin;
            _code = RandomNumberGenerator.GetInt32(100_000_000).ToString("D8", CultureInfo.InvariantCulture);
            _expires = now + 300_000;
            Console.WriteLine($"Pairing requested by {origin}. Check this address before entering your code.");
            Console.WriteLine($"Pairing code: {_code} (one use, valid for 5 minutes)");
            Console.WriteLine($"Enter only in {Site} or your local Sonic Mambo development page.");
        }
    }

    public string? Pair(string origin, ReadOnlyMemory<byte> message)
    {
        using var doc = JsonDocument.Parse(message);
        var root = doc.RootElement;
        string? code = root.GetProperty("type").GetString() == "pair" ? root.GetProperty("code").GetString() : null;
        lock (_gate)
        {
            long now = Environment.TickCount64;
            const string locked = "Wait a minute, then check the connection again.";
            if (now < _lockedUntil) return locked;
            if (_code == null || now >= _expires || origin != _origin)
            {
                RequestCode(origin);
                return "Code expired or already used. Enter the latest code in the bridge window.";
            }
            if (code != null && CryptographicOperations.FixedTimeEquals(
                Encoding.UTF8.GetBytes(_code), Encoding.UTF8.GetBytes(code)))
            {
                _code = null;
                _misses = 0;
                Console.WriteLine("Paired. Close this window to end all connections.");
                return null;
            }
            if (++_misses < 5) return "Incorrect code. Check the latest code in the bridge window.";
            _misses = 0;
            _code = null;
            _lockedUntil = now + 60_000;
            return locked;
        }
    }
}
