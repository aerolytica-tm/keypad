using System.Text.RegularExpressions;
namespace KeyPadApp;

/// The program's files: settings, what each key opens, and a copy of the keypad before every save.
sealed class Store(string folder)
{
    readonly object gate = new();
    public string Folder => folder;
    string At(string name) => Path.Combine(folder, name);
    string Copies => Path.Combine(folder, "keypad copies");

    public string? Read(string name) { lock (gate) return File.Exists(At(name)) ? File.ReadAllText(At(name)) : null; }
    /// Written to one side first, so a power cut can't leave half a file. The one before is kept as .bak.
    public void Write(string name, string text)
    {
        lock (gate)
        {
            Directory.CreateDirectory(folder);
            var temp = At(name + ".new"); File.WriteAllText(temp, text);
            if (File.Exists(At(name))) File.Replace(temp, At(name), At(name + ".bak")); else File.Move(temp, At(name));
        }
    }
    /// A settings file that can't be read is set aside rather than overwritten.
    public void SetAside(string name) { lock (gate) if (File.Exists(At(name))) File.Move(At(name), At($"{name}.unreadable-{DateTime.Now:yyyyMMdd-HHmmss}")); }

    public string AddCopy(string text)
    {
        Directory.CreateDirectory(Copies);
        var name = $"{DateTime.Now:yyyy-MM-dd-HHmmssfff}.json"; File.WriteAllText(Path.Combine(Copies, name), text); return name;
    }
    public string[] ListCopies() => Directory.Exists(Copies) ? [.. Directory.GetFiles(Copies, "*.json").Select(f => Path.GetFileName(f)).OrderDescending().Take(50)] : [];
    public string ReadCopy(string name) => Regex.IsMatch(name, @"^[\d-]+\.json$") ? File.ReadAllText(Path.Combine(Copies, name)) : throw new Exception("No such copy");
}
