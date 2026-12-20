using System.Runtime.InteropServices;
using static SonicMamboBridge.CoreAudio;

namespace SonicMamboBridge;

// Event-driven, shared device access. COM and all waits live on the playback
// thread. The ASIO producer only writes to MonitorBuffer.
internal sealed class SharedMonitor : IDisposable
{
    private const uint EventCallback = 0x40000;
    private readonly int _device, _sampleRate, _block;
    private readonly AutoResetEvent _ready = new(false);
    private readonly ManualResetEventSlim _opened = new();
    private readonly Thread _thread;
    private volatile bool _stop;
    private bool _started;
    public bool Running => _thread.IsAlive && !_stop;
    public double PeriodMs { get; private set; }

    public MonitorBuffer Audio { get; private set; } = null!;

    [DllImport("avrt.dll", CharSet = CharSet.Unicode)]
    private static extern nint AvSetMmThreadCharacteristics(string task, ref uint index);
    [DllImport("avrt.dll")]
    private static extern bool AvRevertMmThreadCharacteristics(nint handle);

    private SharedMonitor(int device, int sampleRate, int block)
    {
        _device = device;
        _sampleRate = sampleRate;
        _block = block;
        _thread = new Thread(Run) { IsBackground = true, Name = "SonicMambo-SharedMonitor" };
    }

    public static SharedMonitor? Open(int device, int sampleRate, int block)
    {
        var monitor = new SharedMonitor(device, sampleRate, block);
        monitor._thread.Start();
        monitor._opened.Wait();
        if (monitor._started) return monitor;
        monitor.Dispose();
        return null;
    }

    private void Run()
    {
        IDevices? devices = null;
        IDevice? device = null;
        IAudioClient3? client = null;
        IRenderer? renderer = null;
        nint format = 0, mmcss = 0;
        try
        {
            devices = (IDevices)new DeviceEnumerator();
            if (_device < 0) devices.GetDefaultAudioEndpoint(0, 0, out device);
            else devices.GetDevice(EndpointId(_device), out device);
            device.Activate(typeof(IAudioClient3).GUID, 23, 0, out var stream);
            client = (IAudioClient3)stream;
            client.GetMixFormat(out format);
            var mix = Marshal.PtrToStructure<MixFormat>(format);
            // Leave sample-rate or layout conversion to the legacy Windows mapper.
            if (mix.SampleRate != _sampleRate || !mix.IsFloat || mix.Channels != 2 || mix.BlockAlign != 8)
                return;

            client.GetSharedModeEnginePeriod(format, out uint normal, out uint step, out uint min, out _);
            if (step == 0 || min == 0 || normal < min) return;
            uint period = Math.Clamp((uint)Math.Ceiling(_sampleRate * 0.005 / step) * step, min, normal);
            client.InitializeSharedAudioStream(EventCallback, period, format, 0);
            client.SetEventHandle(_ready.SafeWaitHandle.DangerousGetHandle());
            client.GetService(typeof(IRenderer).GUID, out object service);
            renderer = (IRenderer)service;
            client.GetBufferSize(out uint capacity);
            uint target = Math.Min(capacity, 2 * period);
            if (target < period) return;

            Audio = new MonitorBuffer((int)period, _block, eventDriven: true);
            PeriodMs = period * 1000.0 / _sampleRate;
            uint index = 0;
            mmcss = AvSetMmThreadCharacteristics("Pro Audio", ref index);
            renderer.GetBuffer(target, out _);
            renderer.ReleaseBuffer(target, 2); // AUDCLNT_BUFFERFLAGS_SILENT
            client.Start();
            _started = true;
            _opened.Set();

            while (!_stop)
            {
                if (!_ready.WaitOne(100) || _stop) continue;
                client.GetCurrentPadding(out uint queued);
                while (queued < target)
                {
                    uint count = Math.Min(period, target - queued);
                    renderer.GetBuffer(count, out var output);
                    FillOutput(output, (int)count);
                    renderer.ReleaseBuffer(count, 0);
                    queued += count;
                }
            }
        }
        catch (Exception ex)
        {
            // The caller falls back to waveOut for a failed open. After an unplug,
            // a new selection can reopen the same endpoint.
            System.Diagnostics.Trace.WriteLine($"Shared playback stopped: {ex.Message}");
        }
        finally
        {
            _opened.Set();
            if (mmcss != 0) AvRevertMmThreadCharacteristics(mmcss);
            if (_started) try { client?.Stop(); } catch (COMException) { }
            if (renderer != null) Marshal.ReleaseComObject(renderer);
            if (format != 0) Marshal.FreeCoTaskMem(format);
            if (client != null) Marshal.ReleaseComObject(client);
            if (device != null) Marshal.ReleaseComObject(device);
            if (devices != null) Marshal.ReleaseComObject(devices);
        }
    }

    private unsafe void FillOutput(nint output, int frames)
    {
        Audio.Read(new Span<float>((void*)output, frames * 2));
    }

    public void Dispose()
    {
        _stop = true;
        _ready.Set();
        _thread.Join();
        _opened.Dispose();
        _ready.Dispose();
    }
}
