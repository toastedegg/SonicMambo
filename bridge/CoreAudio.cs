using System.Runtime.InteropServices;

namespace SonicMamboBridge;

// Only the Core Audio methods used by the monitor. Slots are in Windows SDK
// order, including the inherited IAudioClient and IAudioClient2 methods.
internal static class CoreAudio
{
    private const uint QueryId = 0x0800 + 17;
    private const uint QueryIdSize = 0x0800 + 18;

    [DllImport("winmm.dll")]
    private static extern uint waveOutMessage(nint device, uint message, nint data, nuint size);

    public static unsafe string EndpointId(int index)
    {
        // Driver display names can be truncated or duplicated. Ask the mapper
        // for the exact endpoint associated with the user's existing selection.
        uint size = 0;
        if (waveOutMessage(index, QueryIdSize, (nint)(&size), 0) != 0 || size < 4 || size > 65536)
            throw new InvalidOperationException("Could not identify the selected speaker.");
        var name = new char[(size + 1) / 2];
        fixed (char* buffer = name)
        {
            if (waveOutMessage(index, QueryId, (nint)buffer, size) != 0)
                throw new InvalidOperationException("Could not open the selected speaker.");
        }
        return new string(name).TrimEnd('\0');
    }

    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    public class DeviceEnumerator { }

    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IDevices
    {
        void EnumAudioEndpoints(int flow, uint state, out nint devices);
        void GetDefaultAudioEndpoint(int flow, int role, out IDevice device);
        void GetDevice([MarshalAs(UnmanagedType.LPWStr)] string id, out IDevice device);
    }

    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IDevice
    {
        void Activate(in Guid type, uint context, nint options, [MarshalAs(UnmanagedType.IUnknown)] out object client);
    }

    [ComImport, Guid("7ED4EE07-8E67-4CD4-8C1A-2B7A5987AD42"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IAudioClient3
    {
        void Initialize(int mode, uint flags, long duration, long period, nint format, nint session);
        void GetBufferSize(out uint frames);
        void GetStreamLatency(out long time);
        void GetCurrentPadding(out uint frames);
        void IsFormatSupported(int mode, nint format, out nint closest);
        void GetMixFormat(out nint format);
        void GetDevicePeriod(out long normal, out long minimum);
        void Start();
        void Stop();
        void Reset();
        void SetEventHandle(nint handle);
        void GetService(in Guid type, [MarshalAs(UnmanagedType.IUnknown)] out object service);
        void IsOffloadCapable(int category, out int capable);
        void SetClientProperties(nint properties);
        void GetBufferSizeLimits(nint format, int events, out long min, out long max);
        void GetSharedModeEnginePeriod(nint format, out uint normal, out uint step, out uint min, out uint max);
        void GetCurrentSharedModeEnginePeriod(out nint format, out uint frames);
        void InitializeSharedAudioStream(uint flags, uint frames, nint format, nint session);
    }

    [ComImport, Guid("F294ACFC-3146-4483-A7BF-ADDCA7C260E2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IRenderer
    {
        void GetBuffer(uint frames, out nint address);
        void ReleaseBuffer(uint frames, uint flags);
    }

    [StructLayout(LayoutKind.Sequential, Pack=2)]
    public struct MixFormat
    {
        public ushort Tag, Channels;
        public uint SampleRate, ByteRate;
        public ushort BlockAlign, Bits, Extra, ValidBits;
        public uint ChannelMask;
        public Guid SubFormat;
        public readonly bool IsFloat => Bits == 32 &&
            (Tag == 3 || (Tag == 0xfffe && Extra >= 22 && SubFormat == new Guid("00000003-0000-0010-8000-00aa00389b71")));
    }
}
