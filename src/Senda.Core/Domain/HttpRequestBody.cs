namespace Senda.Core.Domain;

public abstract record HttpRequestBody
{
    private protected HttpRequestBody()
    {
    }

    public static NoneBody None { get; } = new();
}

public sealed record NoneBody : HttpRequestBody;

public sealed record RawTextBody(
    string Content,
    string ContentType = "text/plain") : HttpRequestBody;

public sealed record JsonBody(
    string Content) : HttpRequestBody;

public sealed record FormUrlEncodedBody(
    IReadOnlyList<KeyValueEntry> Fields) : HttpRequestBody;

public sealed record MultipartFormDataBody(
    IReadOnlyList<MultipartField> Fields) : HttpRequestBody;

public abstract record MultipartField(
    string Name,
    bool Enabled = true,
    string? ContentType = null)
{
    private protected MultipartField() : this(string.Empty)
    {
    }
}

public sealed record MultipartTextField(
    string Name,
    string Value,
    bool Enabled = true,
    string? ContentType = null) : MultipartField(Name, Enabled, ContentType);

public sealed record MultipartFileField(
    string Name,
    string FilePath,
    string? FileName = null,
    bool Enabled = true,
    string? ContentType = null) : MultipartField(Name, Enabled, ContentType);
