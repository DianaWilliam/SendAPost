using Senda.Core.Domain;

namespace Senda.Persistence.Repositories;

public enum PersistenceDiagnosticKind
{
    InvalidJson,
    UnsupportedSchemaVersion,
    InvalidDocument,
    DuplicateId,
    IoError
}

public sealed record PersistenceDiagnostic(
    string RelativePath,
    PersistenceDiagnosticKind Kind,
    string Message);

public sealed record WorkspaceLoadResult(
    WorkspaceSnapshot? Snapshot,
    IReadOnlyList<PersistenceDiagnostic> Diagnostics)
{
    public bool IsSuccess => Snapshot is not null;
    public bool HasWarnings => Diagnostics.Count > 0;
}

internal sealed class UnsupportedSchemaVersionException(int schemaVersion, int maxSupportedVersion)
    : FormatException($"Unsupported schemaVersion {schemaVersion}. Expected between 1 and {maxSupportedVersion}.");
