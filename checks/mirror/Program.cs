using SonicMamboBridge;

// Simulate interface callbacks and a headset returning several buffers together.
// A continuous tone must stay continuous across buffer boundaries and ring wrap.
foreach (bool shared in new[] { false, true })
foreach (int block in new[] { 64, 256, 1024, 4096 })
foreach (double rate in new[] { 0.9998, 1.0002 })
{
    int chunk = shared ? 480 : 320;
    var mirror = new MonitorBuffer(chunk, block, shared);
    var pcm = new float[2 * chunk];
    var left = new float[block];
    var right = new float[block];
    long sent = 0;
    int started = -1, crossings = 0;
    float previous = 0;
    for (int i = 0; i < 4500; i++)
    {
        // Simulate the measured 10 ms shared stream with 1.5 ms scheduling jitter,
        // and the legacy route with one to three simultaneous completions.
        double sourceTime = shared ? (i * chunk + Math.Sin(i * 1.7) * 72) * rate
                                   : (i % 4 == 0 ? i : i - i % 4 + 3) * chunk * rate;
        while (sent + block <= sourceTime)
        {
            for (int j = 0; j < block; j++)
            {
                left[j] = (float)(0.75 * Math.Sin(2 * Math.PI * 220 * (sent + j) / 48000));
                right[j] = -left[j];
            }
            mirror.Write(left, right);
            sent += block;
        }
        mirror.Read(pcm);
        if (pcm.All(x => x == 0))
        {
            if (started >= 0) throw new Exception($"Underrun on block {block}, chunk {i}");
            continue;
        }
        if (started < 0) started = i;
        for (int j = 0; j < pcm.Length; j += 2)
        {
            if (pcm[j] != -pcm[j+1] || Math.Abs(pcm[j] - previous) > 0.022f)
                throw new Exception("PCM discontinuity or channel corruption");
            if (previous <= 0 && pcm[j] > 0) crossings++;
            previous = pcm[j];
        }
    }
    double hz = crossings * 48000.0 / ((4500 - started) * chunk);
    if (started < 0 || Math.Abs(hz - 220) > 0.3) throw new Exception($"Pitch changed to {hz} Hz");
    if (mirror.Underruns != 0) throw new Exception("Monitor queue starved");
    Console.WriteLine($"Pass: shared={shared}, {block} frames, {rate} relative clock, {hz:F2} Hz");
}
