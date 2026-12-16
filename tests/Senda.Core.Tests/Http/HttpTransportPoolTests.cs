using Senda.Core.Domain;
using Senda.Core.Http;

namespace Senda.Core.Tests.Http;

public sealed class HttpTransportPoolTests
{
    [Fact]
    public void RentInvoker_ShouldReuseInstanceForEqualCacheKeysEvenWhenTimeoutDiffers()
    {
        using var pool = new HttpTransportPool();

        var profileA1 = new TransportProfile { VerifySsl = true, Timeout = TimeSpan.FromSeconds(10) };
        var profileA2 = new TransportProfile { VerifySsl = true, Timeout = TimeSpan.FromSeconds(60) };
        var profileB = new TransportProfile { VerifySsl = false, Timeout = TimeSpan.FromSeconds(10) };

        using HttpInvokerLease lease1 = pool.RentInvoker(profileA1);
        using HttpInvokerLease lease2 = pool.RentInvoker(profileA2);
        using HttpInvokerLease lease3 = pool.RentInvoker(profileB);

        Assert.Same(lease1.Invoker, lease2.Invoker);
        Assert.NotSame(lease1.Invoker, lease3.Invoker);
    }

    [Fact]
    public async Task RentInvoker_ShouldReturnSingleInstanceUnderConcurrency()
    {
        using var pool = new HttpTransportPool();
        var profile = TransportProfile.Default;

        Task<HttpInvokerLease>[] tasks = Enumerable.Range(0, 16)
            .Select(_ => Task.Run(() => pool.RentInvoker(profile)))
            .ToArray();

        HttpInvokerLease[] leases = await Task.WhenAll(tasks);

        try
        {
            Assert.All(leases, lease => Assert.Same(leases[0].Invoker, lease.Invoker));
        }
        finally
        {
            foreach (HttpInvokerLease lease in leases)
            {
                lease.Dispose();
            }
        }
    }

    [Fact]
    public void ClearAndEviction_ShouldNotDisposeInvokerWhileLeaseIsActive()
    {
        using var pool = new HttpTransportPool(maxCachedProfiles: 2);

        var profile1 = new TransportProfile { MaxRedirects = 1 };
        var profile2 = new TransportProfile { MaxRedirects = 2 };
        var profile3 = new TransportProfile { MaxRedirects = 3 };

        HttpInvokerLease lease1 = pool.RentInvoker(profile1);
        using (HttpInvokerLease lease2 = pool.RentInvoker(profile2))
        {
            Assert.NotNull(lease2.Invoker);
        }

        // Acima do limite: aciona eviction de profile2/profile1, mas lease1 ainda esta ativo.
        using HttpInvokerLease lease3 = pool.RentInvoker(profile3);

        // Clear explicito com lease1 e lease3 ainda ativos nao deve lançar nem invalidar imediatamente.
        pool.Clear();

        // Novo aluguel para profile1 apos Clear deve gerar uma instancia nova.
        using HttpInvokerLease newLease1 = pool.RentInvoker(profile1);
        Assert.NotSame(lease1.Invoker, newLease1.Invoker);

        lease1.Dispose();
    }
}
