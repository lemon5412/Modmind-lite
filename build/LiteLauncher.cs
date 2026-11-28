using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Windows.Forms;
using System.Reflection;

[assembly: AssemblyTitle("ModMind 极速版")]
[assembly: AssemblyProduct("ModMind Lite")]

internal static class LiteLauncher
{
    // ProcessStartInfo on .NET Framework takes a single Windows command line.
    private static string Quote(string argument)
    {
        var quoted = new StringBuilder("\"");
        int slashes = 0;
        foreach (char c in argument)
        {
            if (c == '\\') { slashes++; continue; }
            quoted.Append('\\', c == '"' ? slashes * 2 + 1 : slashes);
            quoted.Append(c);
            slashes = 0;
        }
        return quoted.Append('\\', slashes * 2).Append('"').ToString();
    }

    [STAThread]
    private static int Main(string[] args)
    {
        string program = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "程序文件", "ModMind Lite.exe");
        try
        {
            if (!File.Exists(program)) throw new FileNotFoundException("请完整解压下载包，并将启动程序和「程序文件」文件夹放在一起。");
            using (Process.Start(new ProcessStartInfo(program, string.Join(" ", Array.ConvertAll(args, Quote))) { UseShellExecute = false })) {}
            return 0;
        }
        catch (Exception error)
        {
            if (!(error is IOException || error is Win32Exception || error is UnauthorizedAccessException)) throw;
            MessageBox.Show(error.Message, "ModMind 极速版", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
}

