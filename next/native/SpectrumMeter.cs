using NAudio.Dsp;
namespace Notch.Native;

internal sealed class SpectrumMeter
{
    // Keep the original scale for decoders, while rendering transients as well as
    // sustained notes. A 50% overlap gives each short attack a full window.
    private const int Size=2048, Count=24;
    private readonly Complex[] spectrum=new Complex[Size];
    private readonly float[] samples=new float[Size];
    private readonly float[] levels=new float[Count];
    private readonly double[] bands=new double[Count], mean=new double[Count];
    private readonly int[] edges=new int[Count+1];
    private static readonly float[] Window=Enumerable.Range(0,Size)
        .Select(i=>(float)FastFourierTransform.HammingWindow(i,Size)).ToArray();
    private int index, remaining=Size, sampleRate;
    private double referencePeak;
    public static float Decode(byte[] bytes,int offset,int width,bool floating) => width switch {
        4 => floating?BitConverter.ToSingle(bytes,offset):BitConverter.ToInt32(bytes,offset)/2147483648f,
        3 => ((bytes[offset]|bytes[offset+1]<<8|bytes[offset+2]<<16)<<8>>8)/8388608f,
        2 => BitConverter.ToInt16(bytes,offset)/32768f,
        _ => 0
    };
    public float[]? Push(float sample,int rate)
    {
        samples[index]=float.IsFinite(sample)?sample:0;
        index=(index+1)&(Size-1);
        if(--remaining>0)return null;
        remaining=Size/2;
        if(rate<=0)return null;
        if(sampleRate!=rate) {
            sampleRate=rate;
            // Distinct bins at the bass end, then logarithmic spacing. Never
            // count the very same FFT bin as two neighbouring bars.
            for(int b=0;b<=Count;b++) {
                double hz=45*Math.Pow(200,b/(double)Count);
                edges[b]=Math.Clamp((int)Math.Round(hz*Size/rate),b==0?1:edges[b-1]+1,Size/2-Count+b);
            }
        }
        for(int i=0;i<Size;i++){
            spectrum[i].X=samples[(index+i)&(Size-1)]*Window[i];
            spectrum[i].Y=0;
        }
        FastFourierTransform.FFT(true,11,spectrum);
        double peak=0;
        for(int b=0;b<Count;b++) {
            double energy=0;
            for(int k=edges[b];k<edges[b+1];k++)
                energy+=spectrum[k].X*spectrum[k].X+spectrum[k].Y*spectrum[k].Y;
            // Sum power over a band rather than averaging away its treble.
            bands[b]=Math.Sqrt(energy);
            peak=Math.Max(peak,bands[b]);
        }
        double dt=remaining/(double)rate;
        referencePeak=Math.Max(peak,referencePeak*Math.Exp(-dt/.95));
        double reference=Math.Max(.0006,referencePeak);
        double adapt=1-Math.Exp(-dt/.42);
        double release=1-Math.Exp(-dt/.045);
        for(int b=0;b<Count;b++) {
            double amplitude=bands[b];
            double db=20*Math.Log10(Math.Max(1e-8,amplitude));
            // Relative dynamics survive low endpoint volume. Absolute level
            // still matters and the noise floor always wins in silence.
            double gate=Math.Clamp((db+102)/19,0,1);
            double weight=Math.Clamp((db+86)/65,0,1);
            double body=Math.Clamp(1+20*Math.Log10(Math.Max(1e-6,amplitude/reference))/45,0,1);
            double contrast=Math.Clamp((amplitude-mean[b])/(mean[b]+reference*.012),-.8,1.45);
            double energy=Math.Max(0,body*(.29+.30*weight)+contrast*.345);
            double target=gate*(energy>.68?.68+.245*Math.Tanh((energy-.68)/.245):energy);
            mean[b]+=(amplitude-mean[b])*adapt;
            levels[b]+=(float)((target-levels[b])*(target>levels[b]?.92:release));
            if(levels[b]<.001f)levels[b]=0;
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
        // Compare the same quiet changing envelope at both supported sample
        // rates. Sustained content must settle and gaps must fall to zero.
        foreach(var rate in new[]{44100,48000}){
            var meter=new SpectrumMeter();
            var peaks=new List<float>();
            for(int n=0;n<rate*2;n++) {
                double level=n% (rate/4)<rate/15?.016:.001;
                if(meter.Push((float)(level*Math.Sin(n*2*Math.PI*880/rate)),rate) is {} v)
                    peaks.Add(v.Max());
            }
            Require(peaks.Count>=80 && peaks.Skip(15).Max()-peaks.Skip(15).Min()>.42,"Soft attacks must remain visible");
            Require(peaks.Count(p=>p>.9)<peaks.Count/5,"Quiet transients must not pin the meter");
            float end=1;
            for(int n=0;n<rate/2;n++)if(meter.Push(0,rate) is {} v)end=v.Max();
            Require(end==0,"After playback the display must settle at zero");
        }
        Require(Array.IndexOf(loud,loud.Max())!=Array.IndexOf(high,high.Max()),"Frequency bands must move independently");
        Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(new{ok=true,formats=new[]{"Float32","PCM32","PCM24","PCM16"},quietPeak=quiet.Max(),loudPeak=loud.Max(),hotBars=loud.Count(v=>v>.7),silence=silence.Max(),microphoneOpened=false,audioPlayed=false}));
    }
}
