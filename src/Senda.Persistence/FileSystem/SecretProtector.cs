using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using System.Security.Cryptography;
using System.Text;

namespace Senda.Persistence.FileSystem;

public interface ISecretProtector
{
    string Protect(string plaintext);

    string Unprotect(string storedValue);

    bool IsProtected(string storedValue);
}

public sealed class SecretUnprotectException : CryptographicException
{
    public SecretUnprotectException(string message)
        : base(message)
    {
    }

    public SecretUnprotectException(string message, Exception innerException)
        : base(message, innerException)
    {
    }
}

public sealed class PlatformSecretProtector : ISecretProtector
{
    public const string EncryptedPrefix = "enc:";
    public const string DpapiV1Prefix = "enc:dpapi:v1:";

    public bool IsProtected(string storedValue)
    {
        return !string.IsNullOrEmpty(storedValue) &&
            storedValue.StartsWith(EncryptedPrefix, StringComparison.Ordinal);
    }

    public string Protect(string plaintext)
    {
        ArgumentNullException.ThrowIfNull(plaintext);

        if (OperatingSystem.IsWindows())
        {
            return ProtectWindowsDpapi(plaintext);
        }

        // Linux/macOS: values remain plaintext on disk with restricted 0600 file permissions
        // enforced by AtomicFileWriter. Keychain / libsecret backends can be plugged here later.
        return plaintext;
    }

    public string Unprotect(string storedValue)
    {
        ArgumentNullException.ThrowIfNull(storedValue);

        if (!IsProtected(storedValue))
        {
            // Backward compatibility for legacy plaintext entries.
            return storedValue;
        }

        if (storedValue.StartsWith(DpapiV1Prefix, StringComparison.Ordinal))
        {
            if (!OperatingSystem.IsWindows())
            {
                throw new SecretUnprotectException(
                    "DPAPI-protected secret cannot be decrypted on this operating system.");
            }

            return UnprotectWindowsDpapi(storedValue[DpapiV1Prefix.Length..]);
        }

        throw new SecretUnprotectException(
            "Secret uses an unsupported protection format.");
    }

    [SupportedOSPlatform("windows")]
    private static string ProtectWindowsDpapi(string plaintext)
    {
        byte[] plaintextBytes = Encoding.UTF8.GetBytes(plaintext);
        byte[] protectedBytes = DpapiNative.Protect(plaintextBytes);
        return string.Concat(DpapiV1Prefix, Convert.ToBase64String(protectedBytes));
    }

    [SupportedOSPlatform("windows")]
    private static string UnprotectWindowsDpapi(string base64Payload)
    {
        byte[] protectedBytes;
        try
        {
            protectedBytes = Convert.FromBase64String(base64Payload);
        }
        catch (FormatException ex)
        {
            throw new SecretUnprotectException(
                "DPAPI-protected secret payload is not valid Base64.",
                ex);
        }

        byte[] plaintextBytes = DpapiNative.Unprotect(protectedBytes);
        return Encoding.UTF8.GetString(plaintextBytes);
    }

    [SupportedOSPlatform("windows")]
    private static class DpapiNative
    {
        private const int CryptprotectUiForbidden = 0x01;

        [StructLayout(LayoutKind.Sequential)]
        private struct DataBlob
        {
            public int CbData;
            public nint PbData;
        }

        [DllImport("crypt32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CryptProtectData(
            ref DataBlob pDataIn,
            string? szDataDescr,
            nint pOptionalEntropy,
            nint pvReserved,
            nint pPromptStruct,
            int dwFlags,
            out DataBlob pDataOut);

        [DllImport("crypt32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CryptUnprotectData(
            ref DataBlob pDataIn,
            nint ppszDataDescr,
            nint pOptionalEntropy,
            nint pvReserved,
            nint pPromptStruct,
            int dwFlags,
            out DataBlob pDataOut);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern nint LocalFree(nint hMem);

        public static byte[] Protect(byte[] plaintext)
        {
            GCHandle handle = GCHandle.Alloc(plaintext, GCHandleType.Pinned);
            DataBlob inputBlob = new()
            {
                CbData = plaintext.Length,
                PbData = plaintext.Length > 0 ? handle.AddrOfPinnedObject() : nint.Zero
            };
            DataBlob outputBlob = default;

            try
            {
                if (!CryptProtectData(
                        ref inputBlob,
                        null,
                        nint.Zero,
                        nint.Zero,
                        nint.Zero,
                        CryptprotectUiForbidden,
                        out outputBlob))
                {
                    int error = Marshal.GetLastWin32Error();
                    throw new CryptographicException($"DPAPI CryptProtectData failed with Win32 error {error}.");
                }

                byte[] result = new byte[outputBlob.CbData];
                if (outputBlob.CbData > 0)
                {
                    Marshal.Copy(outputBlob.PbData, result, 0, outputBlob.CbData);
                }

                return result;
            }
            finally
            {
                if (outputBlob.PbData != nint.Zero)
                {
                    LocalFree(outputBlob.PbData);
                }

                handle.Free();
            }
        }

        public static byte[] Unprotect(byte[] protectedBytes)
        {
            GCHandle handle = GCHandle.Alloc(protectedBytes, GCHandleType.Pinned);
            DataBlob inputBlob = new()
            {
                CbData = protectedBytes.Length,
                PbData = protectedBytes.Length > 0 ? handle.AddrOfPinnedObject() : nint.Zero
            };
            DataBlob outputBlob = default;

            try
            {
                if (!CryptUnprotectData(
                        ref inputBlob,
                        nint.Zero,
                        nint.Zero,
                        nint.Zero,
                        nint.Zero,
                        CryptprotectUiForbidden,
                        out outputBlob))
                {
                    int error = Marshal.GetLastWin32Error();
                    throw new SecretUnprotectException(
                        $"DPAPI CryptUnprotectData failed with Win32 error {error}.");
                }

                byte[] result = new byte[outputBlob.CbData];
                if (outputBlob.CbData > 0)
                {
                    Marshal.Copy(outputBlob.PbData, result, 0, outputBlob.CbData);
                }

                return result;
            }
            finally
            {
                if (outputBlob.PbData != nint.Zero)
                {
                    LocalFree(outputBlob.PbData);
                }

                handle.Free();
            }
        }
    }
}
