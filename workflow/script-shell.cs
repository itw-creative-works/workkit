// workflow/script-shell.cs: npm's script shell on Windows. npm starts its shell
// as a plain program, so this one hands the call to script-shell.sh under Git's
// bash, with npm's process id and its start, which bash cannot see behind it; `--started <pid>`
// prints a process's start, the run ids' read of it (procStart in workflow/lib/run-id.js).
// `workkit setup` builds it with the compiler every Windows ships, into the machine's own folder.

using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

class ScriptShell {
  // What NtQueryInformationProcess fills for a process, its parent's id last; every field pointer-wide, as on each Windows.
  [StructLayout(LayoutKind.Sequential)]
  struct BasicInformation {
    public IntPtr ExitStatus;
    public IntPtr PebBaseAddress;
    public IntPtr AffinityMask;
    public IntPtr BasePriority;
    public IntPtr UniqueProcessId;
    public IntPtr InheritedFromUniqueProcessId;
  }

  [DllImport("ntdll.dll")]
  static extern int NtQueryInformationProcess(IntPtr process, int infoClass, ref BasicInformation info, int size, out int returned);

  // npm's process id, this program's parent's, as text; null where Windows does not say.
  static string NpmPid() {
    BasicInformation basic = new BasicInformation();
    int returned;
    int status = NtQueryInformationProcess(Process.GetCurrentProcess().Handle, 0, ref basic, Marshal.SizeOf(typeof(BasicInformation)), out returned);
    return status == 0 ? basic.InheritedFromUniqueProcessId.ToInt64().ToString() : null;
  }

  // A process's start in one text every reader spells alike, its UTC time in round-trip form; null for a process id with
  // no process, or one Windows will not read.
  static string StartOf(string pid) {
    int id;
    if (!int.TryParse(pid, out id)) return null;
    try {
      using (Process p = Process.GetProcessById(id)) {
        return p.StartTime.ToUniversalTime().ToString("o", CultureInfo.InvariantCulture);
      }
    } catch (Exception) {
      return null;
    }
  }

  static int Main(string[] args) {
    if (args.Length == 2 && args[0] == "--started") {
      string start = StartOf(args[1]);
      if (start != null) Console.Out.WriteLine(start);
      return 0;
    }
    string bash = FindBash();
    if (bash == null) {
      Console.Error.WriteLine("script-shell: no bash.exe on PATH outside the Windows folder and none beside git.exe, so npm's script shell cannot start Git Bash");
      return 127;
    }
    // The engine's order (claudeHome in workflow/lib/platform.js), then USERPROFILE for a start without HOME.
    string claudeHome = Environment.GetEnvironmentVariable("WORKKIT_CLAUDE_HOME");
    if (string.IsNullOrEmpty(claudeHome)) {
      string home = Environment.GetEnvironmentVariable("HOME");
      if (string.IsNullOrEmpty(home)) home = Environment.GetEnvironmentVariable("USERPROFILE") ?? "";
      claudeHome = Path.Combine(home, ".claude");
    }
    // bash's dirname reads only forward slashes.
    string wrapper = Path.Combine(Path.Combine(claudeHome, "workkit"), "script-shell.sh").Replace('\\', '/');
    StringBuilder line = new StringBuilder(Quote(wrapper));
    foreach (string arg in args) line.Append(' ').Append(Quote(arg));
    ProcessStartInfo info = new ProcessStartInfo(bash, line.ToString());
    info.UseShellExecute = false;
    // A deploy run's id (npmRun in deploy-event.js): one deploy run's every event and workspace shares npm's id, as bash's
    // PPID gives it elsewhere, and its start. With none known, an outer run's is taken out, so it never stands for this run.
    string npm = NpmPid();
    string started = npm == null ? null : StartOf(npm);
    if (npm != null) info.EnvironmentVariables["WORKKIT_NPM_PID"] = npm;
    else info.EnvironmentVariables.Remove("WORKKIT_NPM_PID");
    if (started != null) info.EnvironmentVariables["WORKKIT_NPM_START"] = started;
    else info.EnvironmentVariables.Remove("WORKKIT_NPM_START");
    using (Process p = Process.Start(info)) {
      p.WaitForExit();
      return p.ExitCode;
    }
  }

  // The first bash.exe on PATH outside the Windows folder and the Store's app
  // aliases, where WSL's live, else the one beside git.exe's own folder
  // (Git\cmd\git.exe, Git\bin\bash.exe).
  static string FindBash() {
    string localAppData = Environment.GetEnvironmentVariable("LOCALAPPDATA") ?? "";
    string[] skipped = {
      Environment.GetEnvironmentVariable("SystemRoot") ?? "",
      localAppData.Length > 0 ? Path.Combine(Path.Combine(localAppData, "Microsoft"), "WindowsApps") : ""
    };
    string gitDir = null;
    foreach (string entry in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';')) {
      string dir = entry.Trim().Trim('"');
      if (dir.Length == 0) continue;
      if (Array.Exists(skipped, s => s.Length > 0 && dir.StartsWith(s, StringComparison.OrdinalIgnoreCase))) continue;
      if (File.Exists(Path.Combine(dir, "bash.exe"))) return Path.Combine(dir, "bash.exe");
      if (gitDir == null && File.Exists(Path.Combine(dir, "git.exe"))) gitDir = dir;
    }
    if (gitDir != null) {
      string beside = Path.Combine(Path.Combine(Path.GetDirectoryName(gitDir.TrimEnd('\\', '/')) ?? gitDir, "bin"), "bash.exe");
      if (File.Exists(beside)) return beside;
    }
    return null;
  }

  // One argument as CreateProcess's command line carries it: always quoted,
  // backslashes doubled only before a quote, since the msys runtime globs an
  // unquoted argument a native parent hands it.
  static string Quote(string arg) {
    StringBuilder sb = new StringBuilder("\"");
    int slashes = 0;
    foreach (char c in arg) {
      if (c == '\\') { slashes++; continue; }
      sb.Append('\\', c == '"' ? slashes * 2 + 1 : slashes);
      slashes = 0;
      sb.Append(c);
    }
    sb.Append('\\', slashes * 2).Append('"');
    return sb.ToString();
  }
}
