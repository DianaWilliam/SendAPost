using Senda.Core.Domain;
using Senda.Persistence.FileSystem;

namespace Senda.Application.Services;

public static class WorkspaceMultipartPathResolver
{
    public static ResolvedHttpRequest Resolve(ResolvedHttpRequest resolvedRequest, string workspaceRoot)
    {
        ArgumentNullException.ThrowIfNull(resolvedRequest);

        if (resolvedRequest.Body is not MultipartFormDataBody multipart)
        {
            return resolvedRequest;
        }

        if (string.IsNullOrWhiteSpace(workspaceRoot))
        {
            return resolvedRequest;
        }

        bool changed = false;
        var resolvedFields = new MultipartField[multipart.Fields.Count];

        for (int i = 0; i < multipart.Fields.Count; i++)
        {
            MultipartField field = multipart.Fields[i];
            if (field is MultipartFileField fileField &&
                !string.IsNullOrWhiteSpace(fileField.FilePath) &&
                !Path.IsPathRooted(fileField.FilePath))
            {
                string safePath = PathGuard.ResolveSafePath(workspaceRoot, fileField.FilePath);
                resolvedFields[i] = fileField with { FilePath = safePath };
                changed = true;
            }
            else
            {
                resolvedFields[i] = field;
            }
        }

        return changed
            ? resolvedRequest with { Body = new MultipartFormDataBody(resolvedFields) }
            : resolvedRequest;
    }
}
