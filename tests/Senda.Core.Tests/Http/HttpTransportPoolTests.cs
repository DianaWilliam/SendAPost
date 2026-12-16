using Senda.Core.Domain;
using Senda.Core.Http;

namespace Senda.Core.Tests.Http;

public sealed class HttpTransportPoolTests
{
    [Fact]
    public void RentInvoker_ShouldReuseInstanceForEqualProfilesAndSeparateDifferentOnes()
    {
        using var pool = new HttpTransportPool();

        var profileA1 = new TransportProfile { VerifySsl = true, Timeout = TimeSpan.FromSeconds(10) };
        var profileA2 = new TransportProfile { VerifySsl = true, Timeout = TimeSpan.FromSeconds(10) };
        var profileB = new TransportProfile { VerifySsl = false, Timeout = TimeSpan.FromSeconds(10) };

        HttpMessageInvoker invoker1 = pool.RentInvoker(profileA1);
        HttpMessageInvoker invoker2 = pool.RentInvoker(profileA2);
        HttpMessageInvoker invoker3 = pool.RentInvoker(profileB);

        Assert.Same(invoker1, invoker2);
        Assert.NotSame(invoker1, invoker3);
    }

    [Fact]
    public async Task RentInvoker_ShouldReturnSingleInstanceUnderConcurrency()
    {
        using var pool = new HttpTransportPool();
        var profile = TransportProfile.Default;

        Task<HttpMessageInvoker>[] tasks = Enumerable.Range(0, 16)
            .Select(_ => Task.Run(() => pool.RentInvoker(profile)))
            .ToArray();

        HttpMessageInvoker[] invokers = await Task.WhenAll(tasks);

        Assert.All(invokers, invoker => Assert.Same(invokers[0], invoker));
    }
}