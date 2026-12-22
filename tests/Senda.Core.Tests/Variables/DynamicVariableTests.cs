using Senda.Core.Domain;
using Senda.Core.Variables;

namespace Senda.Core.Tests.Variables;

public sealed class DynamicVariableTests
{
    private static readonly string[] BoolValues = ["true", "false"];

    private sealed class FixedTimeProvider(DateTimeOffset fixedUtcNow) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => fixedUtcNow;
    }

    [Fact]
    public void BuiltInTimestamps_ShouldUseInjectedTimeProvider()
    {
        var fixedNow = new DateTimeOffset(2026, 12, 22, 14, 16, 23, 456, TimeSpan.Zero);
        var provider = new SystemDynamicVariableProvider(new FixedTimeProvider(fixedNow));
        var resolver = new VariableResolver(dynamicVariableProvider: provider);

        VariableResolutionResult result = resolver.Resolve(
            "ts={{$timestamp}} ms={{$timestampMs}} iso={{$isoTimestamp}}",
            VariableScopeChain.Empty);

        Assert.Equal(
            $"ts={fixedNow.ToUnixTimeSeconds()} ms={fixedNow.ToUnixTimeMilliseconds()} iso={fixedNow.ToString("O")}",
            result.Value);
        Assert.False(result.Report.HasWarnings);
        Assert.Equal(3, result.Report.ResolvedVariables.Count);
        Assert.All(result.Report.ResolvedVariables, v => Assert.True(v.IsDynamic));
    }

    [Fact]
    public void GuidAndUuid_ShouldGenerateValidLowercaseGuid()
    {
        var resolver = new VariableResolver();
        VariableResolutionResult guidResult = resolver.Resolve("{{$guid}}", VariableScopeChain.Empty);
        VariableResolutionResult uuidResult = resolver.Resolve("{{$uuid}}", VariableScopeChain.Empty);

        Assert.True(Guid.TryParseExact(guidResult.Value, "D", out _));
        Assert.Equal(guidResult.Value.ToLowerInvariant(), guidResult.Value);
        Assert.True(Guid.TryParseExact(uuidResult.Value, "D", out _));
        Assert.Equal(uuidResult.Value.ToLowerInvariant(), uuidResult.Value);
        Assert.NotEqual(guidResult.Value, uuidResult.Value);
    }

    [Fact]
    public void RandomTokens_ShouldBeDeterministicWithSeededRandomFactory()
    {
        var provider = new SystemDynamicVariableProvider(randomFactory: () => new Random(42));
        var resolver = new VariableResolver(dynamicVariableProvider: provider);

        VariableResolutionResult intDefault = resolver.Resolve("{{$randomInt}}", VariableScopeChain.Empty);
        int parsedDefault = int.Parse(intDefault.Value, System.Globalization.CultureInfo.InvariantCulture);
        Assert.InRange(parsedDefault, 0, 1000);

        VariableResolutionResult intRange = resolver.Resolve("{{$randomInt(10,20)}}", VariableScopeChain.Empty);
        int parsedRange = int.Parse(intRange.Value, System.Globalization.CultureInfo.InvariantCulture);
        Assert.InRange(parsedRange, 10, 20);

        VariableResolutionResult intSwapped = resolver.Resolve("{{$randomInt(50,40)}}", VariableScopeChain.Empty);
        int parsedSwapped = int.Parse(intSwapped.Value, System.Globalization.CultureInfo.InvariantCulture);
        Assert.InRange(parsedSwapped, 40, 50);

        VariableResolutionResult hexDefault = resolver.Resolve("{{$randomHex}}", VariableScopeChain.Empty);
        Assert.Equal(16, hexDefault.Value.Length);
        Assert.Matches("^[0-9a-f]{16}$", hexDefault.Value);

        VariableResolutionResult hexClampedLow = resolver.Resolve("{{$randomHex(0)}}", VariableScopeChain.Empty);
        Assert.Equal(1, hexClampedLow.Value.Length);

        VariableResolutionResult hexClampedHigh = resolver.Resolve("{{$randomHex(999)}}", VariableScopeChain.Empty);
        Assert.Equal(128, hexClampedHigh.Value.Length);

        VariableResolutionResult email = resolver.Resolve("{{$randomEmail}}", VariableScopeChain.Empty);
        Assert.Matches("^user-[0-9a-f]{8}@example\\.test$", email.Value);

        VariableResolutionResult boolRes = resolver.Resolve("{{$randomBool}}", VariableScopeChain.Empty);
        Assert.Contains(boolRes.Value, BoolValues);
    }

    [Fact]
    public void UnknownDynamicToken_ShouldBeReportedAsUnresolved()
    {
        var resolver = new VariableResolver();
        VariableResolutionResult result = resolver.Resolve("id={{$unknownToken}}", VariableScopeChain.Empty);

        Assert.Equal("id={{$unknownToken}}", result.Value);
        Assert.True(result.Report.HasWarnings);
        Assert.Contains("$unknownToken", result.Report.UnresolvedVariables);
        Assert.Empty(result.Report.ResolvedVariables);
    }

    [Fact]
    public void RequestResolver_ShouldEvaluateDynamicTokensFreshPerCall()
    {
        var resolver = new RequestResolver();
        var request = new RequestDefinition
        {
            Id = "req-1",
            Name = "Dynamic",
            Method = "GET",
            UrlTemplate = "https://example.test/items/{{$guid}}",
            Headers = [new KeyValueEntry("X-Request-Id", "{{$uuid}}")]
        };

        var first = Assert.IsType<RequestResolutionSuccess>(resolver.Resolve(request, VariableScopeChain.Empty));
        var second = Assert.IsType<RequestResolutionSuccess>(resolver.Resolve(request, VariableScopeChain.Empty));

        Assert.NotEqual(first.Request.Url.AbsoluteUri, second.Request.Url.AbsoluteUri);
        Assert.All(first.Report.ResolvedVariables, v => Assert.True(v.IsDynamic));
    }
}
