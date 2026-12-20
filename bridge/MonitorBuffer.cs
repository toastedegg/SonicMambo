namespace SonicMamboBridge;

// One producer (ASIO) and one consumer (Windows). Neither thread waits on the other.
// Windows and the interface have independent clocks even at the same nominal rate.
internal sealed class MonitorBuffer
{
    private readonly float[] _samples;
    private readonly int _capacity, _mask, _preroll;
    private long _read, _written;
    private bool _playing;
    public int Underruns { get; private set; }
    private double _fraction, _correction;

    public MonitorBuffer(int chunk, int asioBlock, bool eventDriven = false)
    {
        // Shared audio wakes once per period. waveOut may request three at once.
        _preroll = (eventDriven ? chunk + chunk / 2 : chunk * 3) + asioBlock;
        _capacity = (int)System.Numerics.BitOperations.RoundUpToPowerOf2((uint)(_preroll * 6));
        _mask = _capacity - 1;
        _samples = new float[2 * _capacity];
    }

    public void Write(ReadOnlySpan<float> left, ReadOnlySpan<float> right)
    {
        int frames = Math.Max(left.Length, right.Length);
        long write = _written;
        if (write - Volatile.Read(ref _read) + frames > _capacity) return;
        for (int i = 0; i < frames; i++)
        {
            int j = ((int)(write + i) & _mask) * 2;
            _samples[j] = i < left.Length ? left[i] : 0;
            _samples[j + 1] = i < right.Length ? right[i] : 0;
        }
        Volatile.Write(ref _written, write + frames);
    }

    public void Read(Span<float> stereo)
    {
        int frames = stereo.Length / 2;
        long read = _read;
        long available = Volatile.Read(ref _written) - read;
        if (available > _capacity - _preroll)
        {
            // Recover bounded latency only after a long device stall.
            read += available - _preroll;
            available = _preroll;
            _fraction = 0;
        }
        if ((!_playing && available < _preroll) || available < frames * 1.002 + 2)
        {
            // Never consume a partial block and repeatedly splice silence into it.
            if (_playing) Underruns++;
            stereo.Clear();
            _playing = false;
            _correction = 0;
            return;
        }
        _playing = true;

        // Slowly steer the read rate (at most 0.15%) to follow device-clock drift.
        double error = (available - _preroll) / (double)_preroll;
        _correction += 0.01 * (Math.Clamp(error * 0.003, -0.0015, 0.0015) - _correction);
        double cursor = _fraction;
        for (int i = 0; i < frames; i++)
        {
            int a = ((int)(read + (int)cursor) & _mask) * 2;
            int b = (a + 2) % _samples.Length;
            float x = (float)(cursor - (int)cursor);
            stereo[2 * i] = Limit(_samples[a] + x * (_samples[b] - _samples[a]));
            stereo[2 * i + 1] = Limit(_samples[a + 1] + x * (_samples[b + 1] - _samples[a + 1]));
            cursor += 1 + _correction;
        }
        int consumed = (int)cursor;
        _fraction = cursor - consumed;
        Volatile.Write(ref _read, read + consumed);
    }

    private static float Limit(float value) => float.IsFinite(value) ? Math.Clamp(value, -1f, 1f) : 0;
}
