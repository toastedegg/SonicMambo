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
    private const int BufferCount = 4;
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
    private readonly MonitorBuffer _audio;
    private readonly SharedMonitor? _shared;
    private readonly float[] _waveSamples = [];
    public bool Running => _shared?.Running ?? _worker?.IsAlive == true;
    public double? PeriodMs => _shared?.PeriodMs;
    public int Underruns => _audio.Underruns;
    private readonly bool[] _prepared = new bool[BufferCount];

    private short* _pcmBuffers;
    private WAVEHDR* _headers;
    private IntPtr _hWaveOut;
    private AutoResetEvent? _doneEvent;
    private bool _eventRefAdded;
    private Thread? _worker;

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

    public MonitorMirror(int deviceId, int sampleRate, int asioBlock)
    {
        if (deviceId < -1)
            throw new ArgumentOutOfRangeException(nameof(deviceId), deviceId, "Device id must be -1 (default) or a valid device index.");
        if (sampleRate < 8000 || sampleRate > 192000)
            throw new ArgumentOutOfRangeException(nameof(sampleRate), sampleRate, "Sample rate must be between 8000 and 192000 Hz.");

        uint numDevs = waveOutGetNumDevs();
        if (deviceId >= 0 && (uint)deviceId >= numDevs)
            throw new ArgumentOutOfRangeException(nameof(deviceId), deviceId, $"Device id {deviceId} is out of range (0..{(int)numDevs - 1}).");

        _shared = SharedMonitor.Open(deviceId, sampleRate, asioBlock);
        if (_shared != null)
        {
            _audio = _shared.Audio;
            return;
        }

        // waveOut commonly reports multiple completed blocks in one event.
        _chunkFrames = Math.Clamp(sampleRate / 150, 128, 1280);
        _audio = new MonitorBuffer(_chunkFrames, asioBlock);
        _waveSamples = new float[_chunkFrames * Channels];

        try
        {
            uint chunkBytes = (uint)(_chunkFrames * BlockAlign);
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
                Priority = ThreadPriority.AboveNormal,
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

        _audio.Write(new ReadOnlySpan<float>(left, left==null ? 0 : frames),
                     new ReadOnlySpan<float>(right, right==null ? 0 : frames));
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
                _audio.Read(_waveSamples);
                for (int j = 0; j < _waveSamples.Length; j++)
                    dst[j] = (short)(_waveSamples[j] * 32767);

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

    private void Cleanup()
    {
        Volatile.Write(ref _disposed, 1);
        _shared?.Dispose();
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
    }

    private static string ReadFixedString(char* chars, int maxLength)
    {
        int len = 0;
        while (len < maxLength && chars[len] != '\0')
            len++;
        return new string(chars, 0, len);
    }

}
