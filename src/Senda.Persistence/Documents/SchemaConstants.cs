namespace Senda.Persistence.Documents;

public static class SchemaConstants
{
    public const int CurrentSchemaVersion = 1;

    public const string WorkspaceFileName = "workspace.senda.json";
    public const string FolderMetadataFileName = "_folder.json";
    public const string EnvironmentsDirectoryName = "environments";
    public const string CollectionsDirectoryName = "collections";
    public const string LoadTestsDirectoryName = "load-tests";
    public const string LocalDirectoryName = ".senda.local";
    public const string SecretsFileName = "secrets.json";
    public const string LoadHistoryFileName = "load-history.json";
    public const string HttpHistoryFileName = "http-history.json";
    public const string RequestFileExtension = ".request.json";
    public const string EnvironmentFileExtension = ".env.json";
    public const string LoadScenarioFileExtension = ".load.json";
    public const string GlobalConfigFileName = "global.senda.json";
    public const string GlobalSecretsFileName = "global.secrets.json";
    public const string GitIgnoreFileName = ".gitignore";
    public const string LocalGitIgnoreEntry = ".senda.local/";
}
