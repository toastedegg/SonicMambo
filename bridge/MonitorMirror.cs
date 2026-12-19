using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;

namespace SonicMamboBridge;

internal sealed unsafe class MonitorMirror : IDisposable
{
    private const uint MMSYSERR_NOERROR = 0;
    private const uint WAVE_MAPPER = unchecked((uint)-1);
    private const uint CALLBACK_EVENT = 0x00050000;
    private const ushort WAVE_FORMAT_PCM = 1;
    private const uint WHDR_DONE = 0x00000001;
    private const int MaxNameLength = 32;
    private const int BufferCount = 3;
    private const int Channels = 2;
    private const int BytesPerSample = sizeof(short);
    private const int BlockAlign = Channels * BytesPerSample;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct WAVEOUTCAPSW
    {
        public ushort wMid;
        public ushort wPid;
        public uint vDriverVersion;
        public fixed char szPname[MaxNameLength];
        public uint dwFormats;
        public ushort wChannels;
        public ushort wReserved1;
        public uint dwSupport;
    }

    [StructLayout(LayoutKind.Sequential, Pack = 1)]
    private struct WAVEFORMATEX
    {
        public ushort wFormatTag;
        public ushort nChannels;
        public uint nSamplesPerSec;
        public uint nAvgBytesPerSec;
        public ushort nBlockAlign;
        public ushort wBitsPerSample;
        public ushort cbSize;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct WAVEHDR
    {
        public IntPtr lpData;
        public uint dwBufferLength;
        public uint dwBytesRecorded;
        public nuint dwUser;
        public uint dwFlags;
        public uint dwLoops;
        public IntPtr lpNext;
        public nuint reserved;
    }

    [DllImport("winmm.dll", ExactSpelling = true)]
    private static extern uint waveOutGetNumDevs();

    [DllImport("winmm.dll", ExactSpelling = true, CharSet = CharSet.Unicode)]
    private static extern uint waveOutGetDevCapsW(nuint uDeviceID, WAVEOUTCAPSW* pwoc, uint cbwoc);

    [DllImport("winmm.dll", ExactSpelling = true)]
    private static extern uint waveOutOpen(
        out IntPtr phwo,
        uint uDeviceID,
        ref WAVEFORMATEX pwfx,
        IntPtr dwCallback,
        IntPtr dwInstance,
        uint fdwOpen);

    [DllImport("winmm.dll", ExactSpelling = true)]
    private static extern uint waveOutPrepareHeader(IntPtr hwo, WAVEHDR* pwh, uint cbwh);

    [DllImport("winmm.dll", ExactSpelling = true)]
    private static extern uint waveOutUnprepareHeader(IntPtr hwo, WAVEHDR* pwh, uint cbwh);

    [DllImport("winmm.dll", ExactSpelling = true)]
    private static extern uint waveOutWrite(IntPtr hwo, WAVEHDR* pwh, uint cbwh);

    [DllImport("winmm.dll", ExactSpelling = true)]
    private static extern uint waveOutReset(IntPtr hwo);

    [DllImport("winmm.dll", ExactSpelling = true)]
    private static extern uint waveOutClose(IntPtr hwo);

    private readonly int _chunkFrames;
    private readonly int _ringFrames;
    private readonly int _ringMask;
    private readonly int _maxBacklogFrames;
    private readonly int _targetKeepFrames;
    private readonly bool[] _prepared = new bool[BufferCount];

    private short* _ring;
    private short* _pcmBuffers;
    private WAVEHDR* _headers;
    private IntPtr _hWaveOut;
    private AutoResetEvent? _doneEvent;
    private bool _eventRefAdded;
    private Thread? _worker;

    private long _readFrame;
    private long _writeFrame;
    private volatile bool _stop;
    private int _disposed;

    public static string[] Devices()
    {
        uint count = waveOutGetNumDevs();
        if (count == 0) return Array.Empty<string>();

        var names = new string[count];
        uint capsSize = (uint)sizeof(WAVEOUTCAPSW);
        for (uint i = 0; i < count; i++)
        {
            // Pass the UTF-16 fixed buffer directly. ANSI marshaling truncates endpoint names.
            WAVEOUTCAPSW caps = default;
            if (waveOutGetDevCapsW(i, &caps, capsSize) == MMSYSERR_NOERROR)
            {
                names[i] = ReadFixedString(caps.szPname, MaxNameLength);
            }
            else
            {
                names[i] = string.Empty;
            }
        }
        return names;
    }

    public MonitorMirror(int deviceId, int sampleRate)
    {
        if (deviceId < -1)
            throw new ArgumentOutOfRangeException(nameof(deviceId), deviceId, "Device id must be -1 (default) or a valid device index.");
        if (sampleRate < 8000 || sampleRate > 192000)
            throw new ArgumentOutOfRangeException(nameof(sampleRate), sampleRate, "Sample rate must be between 8000 and 192000 Hz.");

        uint numDevs = waveOutGetNumDevs();
        if (deviceId >= 0 && (uint)deviceId >= numDevs)
            throw new ArgumentOutOfRangeException(nameof(deviceId), deviceId, $"Device id {deviceId} is out of range (0..{(int)numDevs - 1}).");

        _chunkFrames = Math.Clamp(sampleRate / 200, 128, 1024);
        _ringFrames = NextPowerOfTwo(_chunkFrames * 8);
        _ringMask = _ringFrames - 1;
        _maxBacklogFrames = _chunkFrames * 3;
        _targetKeepFrames = _chunkFrames;

        try
        {
            uint chunkBytes = (uint)(_chunkFrames * BlockAlign);
            _ring = (short*)NativeMemory.AllocZeroed((nuint)(_ringFrames * Channels), BytesPerSample);
            _pcmBuffers = (short*)NativeMemory.AllocZeroed((nuint)(BufferCount * _chunkFrames * Channels), BytesPerSample);
            _headers = (WAVEHDR*)NativeMemory.AllocZeroed(BufferCount, (nuint)sizeof(WAVEHDR));

            _doneEvent = new AutoResetEvent(false);
            _doneEvent.SafeWaitHandle.DangerousAddRef(ref _eventRefAdded);
            IntPtr eventHandle = _doneEvent.SafeWaitHandle.DangerousGetHandle();

            var format = new WAVEFORMATEX
            {
                wFormatTag = WAVE_FORMAT_PCM,
                nChannels = Channels,
                nSamplesPerSec = (uint)sampleRate,
                nAvgBytesPerSec = (uint)sampleRate * BlockAlign,
                nBlockAlign = BlockAlign,
                wBitsPerSample = 16,
                cbSize = 0
            };

            uint targetDevice = deviceId == -1 ? WAVE_MAPPER : (uint)deviceId;
            uint mm = waveOutOpen(out _hWaveOut, targetDevice, ref format, eventHandle, IntPtr.Zero, CALLBACK_EVENT);
            if (mm != MMSYSERR_NOERROR || _hWaveOut == IntPtr.Zero)
            {
                _hWaveOut = IntPtr.Zero;
                throw new InvalidOperationException($"waveOutOpen failed (MMRESULT {mm}).");
            }

            uint hdrSize = (uint)sizeof(WAVEHDR);
            for (int i = 0; i < BufferCount; i++)
            {
                WAVEHDR* hdr = &_headers[i];
                hdr->lpData = (IntPtr)(_pcmBuffers + i * _chunkFrames * Channels);
                hdr->dwBufferLength = chunkBytes;

                mm = waveOutPrepareHeader(_hWaveOut, hdr, hdrSize);
                if (mm != MMSYSERR_NOERROR)
                    throw new InvalidOperationException($"waveOutPrepareHeader failed (MMRESULT {mm}).");
                _prepared[i] = true;
            }

            for (int i = 0; i < BufferCount; i++)
            {
                mm = waveOutWrite(_hWaveOut, &_headers[i], hdrSize);
                if (mm != MMSYSERR_NOERROR)
                    throw new InvalidOperationException($"waveOutWrite failed (MMRESULT {mm}).");
            }

            _worker = new Thread(WorkerLoop)
            {
                IsBackground = true,
                Name = "SonicMambo-MonitorMirror"
            };
            _worker.Start();
        }
        catch
        {
            Cleanup();
            throw;
        }
    }

    [MethodImpl(MethodImplOptions.AggressiveOptimization)]
    public void Write(float* left, float* right, int frames)
    {
        if (frames <= 0 || (left == null && right == null) || Volatile.Read(ref _disposed) != 0)
            return;

        short* ring = _ring;
        if (ring == null)
            return;

        long write = _writeFrame;
        long read = Volatile.Read(ref _readFrame);
        long freeLong = _ringFrames - (write - read);
        if (freeLong <= 0)
            return;

        int free = freeLong > _ringFrames ? _ringFrames : (int)freeLong;
        int toWrite = frames < free ? frames : free;
        int mask = _ringMask;

        for (int i = 0; i < toWrite; i++)
        {
            int dstIdx = (int)((write + i) & mask) * Channels;
            float l = left != null ? left[i] : 0f;
            float r = right != null ? right[i] : 0f;
            ring[dstIdx] = FloatToPcm16(l);
            ring[dstIdx + 1] = FloatToPcm16(r);
        }

        Volatile.Write(ref _writeFrame, write + toWrite);
    }

    public void Dispose()
    {
        if (Interlocked.Exchange(ref _disposed, 1) != 0)
            return;
        Cleanup();
    }

    private void WorkerLoop()
    {
        uint hdrSize = (uint)sizeof(WAVEHDR);
        int i = 0;
        while (!_stop)
        {
            // Refill strictly in playback order, even if multiple buffers finish together.
            while (!_stop)
            {
                if (_stop) return;

                WAVEHDR* hdr = &_headers[i];
                if ((Volatile.Read(ref hdr->dwFlags) & WHDR_DONE) == 0)
                    break;

                short* dst = _pcmBuffers + i * _chunkFrames * Channels;
                FillChunk(dst);

                if (waveOutWrite(_hWaveOut, hdr, hdrSize) != MMSYSERR_NOERROR)
                    return;

                i = (i + 1) % BufferCount;
            }

            if (!_stop)
            {
                _doneEvent!.WaitOne(15);
            }
        }
    }

    private void FillChunk(short* dst)
    {
        long read = _readFrame;
        long write = Volatile.Read(ref _writeFrame);
        long available = write - read;

        if (available > _maxBacklogFrames)
        {
            read = write - _targetKeepFrames;
            Volatile.Write(ref _readFrame, read);
            available = _targetKeepFrames;
        }

        int toRead = available <= 0 ? 0 : (available < _chunkFrames ? (int)available : _chunkFrames);
        int mask = _ringMask;
        short* ring = _ring;

        for (int i = 0; i < toRead; i++)
        {
            int srcIdx = (int)((read + i) & mask) * Channels;
            int dstIdx = i * Channels;
            dst[dstIdx] = ring[srcIdx];
            dst[dstIdx + 1] = ring[srcIdx + 1];
        }

        if (toRead < _chunkFrames)
        {
            new Span<short>(dst + toRead * Channels, (_chunkFrames - toRead) * Channels).Clear();
        }

        if (toRead > 0)
        {
            Volatile.Write(ref _readFrame, read + toRead);
        }
    }

    private void Cleanup()
    {
        Volatile.Write(ref _disposed, 1);
        _stop = true;
        _doneEvent?.Set();

        var worker = _worker;
        _worker = null;
        if (worker is { IsAlive: true } && worker != Thread.CurrentThread)
        {
            worker.Join();
        }

        if (_hWaveOut != IntPtr.Zero)
        {
            waveOutReset(_hWaveOut);
            if (_headers != null)
            {
                uint hdrSize = (uint)sizeof(WAVEHDR);
                for (int i = 0; i < BufferCount; i++)
                {
                    if (_prepared[i])
                    {
                        waveOutUnprepareHeader(_hWaveOut, &_headers[i], hdrSize);
                        _prepared[i] = false;
                    }
                }
            }
            waveOutClose(_hWaveOut);
            _hWaveOut = IntPtr.Zero;
        }

        if (_eventRefAdded && _doneEvent != null)
        {
            _doneEvent.SafeWaitHandle.DangerousRelease();
            _eventRefAdded = false;
        }

        _doneEvent?.Dispose();
        _doneEvent = null;

        if (_headers != null)
        {
            NativeMemory.Free(_headers);
            _headers = null;
        }
        if (_pcmBuffers != null)
        {
            NativeMemory.Free(_pcmBuffers);
            _pcmBuffers = null;
        }
        if (_ring != null)
        {
            NativeMemory.Free(_ring);
            _ring = null;
        }
    }

    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    private static short FloatToPcm16(float sample)
    {
        if (sample >= 1.0f) return short.MaxValue;
        if (sample <= -1.0f) return short.MinValue;
        if (float.IsNaN(sample)) return 0;
        return (short)(sample * 32767.0f);
    }

    private static string ReadFixedString(char* chars, int maxLength)
    {
        int len = 0;
        while (len < maxLength && chars[len] != '\0')
            len++;
        return new string(chars, 0, len);
    }

    private static int NextPowerOfTwo(int value)
    {
        int p = 1;
        while (p < value && p > 0) p <<= 1;
        return p;
    }
}
