using NAudio.Dsp;
namespace Notch.Native;

internal sealed class SpectrumMeter
{
    private readonly Complex[] spectrum=new Complex[2048];
    private readonly float[] levels=new float[24];
    private int index;
    private double referencePeak=.06;
    public static float Decode(byte[] bytes,int offset,int width,bool floating) => width switch {
        4 => floating?BitConverter.ToSingle(bytes,offset):BitConverter.ToInt32(bytes,offset)/2147483648f,
        3 => ((bytes[offset]|bytes[offset+1]<<8|bytes[offset+2]<<16)<<8>>8)/8388608f,
        2 => BitConverter.ToInt16(bytes,offset)/32768f,
        _ => 0
    };
    public float[]? Push(float sample,int rate)
    {
        if(!float.IsFinite(sample))sample=0;
        spectrum[index].X=sample*(float)FastFourierTransform.HammingWindow(index,spectrum.Length);
        spectrum[index].Y=0;
        if(++index<spectrum.Length)return null;
        index=0;FastFourierTransform.FFT(true,11,spectrum);
        var bands=new double[levels.Length];var peak=0d;
        for(var b=0;b<bands.Length;b++) {
            var lo=50*Math.Pow(160,b/(double)bands.Length);var hi=50*Math.Pow(160,(b+1)/(double)bands.Length);
            var start=Math.Clamp((int)(lo*spectrum.Length/rate),1,1023);var end=Math.Clamp((int)(hi*spectrum.Length/rate),start+1,1024);
            double energy=0;for(var k=start;k<end;k++)energy+=spectrum[k].X*spectrum[k].X+spectrum[k].Y*spectrum[k].Y;
            bands[b]=Math.Sqrt(energy/(end-start));peak=Math.Max(peak,bands[b]);
        }
        referencePeak=Math.Max(.018,referencePeak*.995+peak*.005);
        for(var b=0;b<bands.Length;b++) {
            var db=20*Math.Log10(Math.Max(1e-6,bands[b]));var ceiling=20*Math.Log10(referencePeak)+12;
            var target=db< -70?0:Math.Pow(Math.Clamp((db+72)/(ceiling+72),0,.9),1.8);
            levels[b]+=(float)((target-levels[b])*(target>levels[b]?.65:.18));
        }
        return levels;
    }
    public static void Verify()
    {
        static void Require(bool ok,string message) { if(!ok)throw new InvalidOperationException(message); }
        Require(Math.Abs(Decode(BitConverter.GetBytes(.5f),0,4,true)-.5)<.00001,"Float format");
        Require(Math.Abs(Decode(BitConverter.GetBytes(1073741824),0,4,false)-.5)<.00001,"PCM32 format");
        Require(Decode(new byte[]{0,0,128},0,3,false)==-1,"PCM24 sign");
        Require(Decode(BitConverter.GetBytes((short)-32768),0,2,false)==-1,"PCM16 sign");
        float[] Tone(double amplitude,double hz) { var meter=new SpectrumMeter();float[] values=Array.Empty<float>();for(var n=0;n<48000;n++)if(meter.Push((float)(amplitude*Math.Sin(n*2*Math.PI*hz/48000)),48000) is {} v)values=v.ToArray();return values; }
        var quiet=Tone(.01,440);var loud=Tone(.8,440);var high=Tone(.8,4000);var silence=Tone(0,440);
        Require(silence.All(v=>v==0),"Silence must stay silent");
        Require(loud.Max()>quiet.Max()+.1,"Dynamic range must be visible");
        Require(loud.Max()<.84&&loud.Count(v=>v>.7)<5,"Headroom must prevent saturated bars");
        Require(Array.IndexOf(loud,loud.Max())!=Array.IndexOf(high,high.Max()),"Frequency bands must move independently");
        Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(new{ok=true,formats=new[]{"Float32","PCM32","PCM24","PCM16"},quietPeak=quiet.Max(),loudPeak=loud.Max(),hotBars=loud.Count(v=>v>.7),silence=silence.Max(),microphoneOpened=false,audioPlayed=false}));
    }
}
