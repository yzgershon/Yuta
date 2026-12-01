using System.Windows.Forms;
namespace Notch.Native;

// WinRT permission requests must run on a UI thread. This broker has no visible
// window and exists only for requests initiated by the user's settings action.
internal sealed class UiDispatcher : IDisposable
{
    private readonly TaskCompletionSource<Control> ready=new(TaskCreationOptions.RunContinuationsAsynchronously);
    private readonly Thread thread;
    internal UiDispatcher()
    {
        thread=new Thread(()=>{
            var control=new Control();_ = control.Handle;
            SynchronizationContext.SetSynchronizationContext(new WindowsFormsSynchronizationContext());
            ready.TrySetResult(control);Application.Run();control.Dispose();
        }){IsBackground=true,Name="Notch permissions"};
        thread.SetApartmentState(ApartmentState.STA);thread.Start();
    }
    internal async Task<T> Run<T>(Func<Task<T>> work)
    {
        var control=await ready.Task;
        var result=new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
        control.BeginInvoke(async ()=>{try{result.TrySetResult(await work());}catch(Exception e){result.TrySetException(e);}});
        return await result.Task;
    }
    public void Dispose(){if(ready.Task.IsCompletedSuccessfully){var control=ready.Task.Result;if(!control.IsDisposed)control.BeginInvoke(()=>Application.ExitThread());}}
}
