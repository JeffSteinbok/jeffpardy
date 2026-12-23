using Azure;
using Azure.Core;
using Azure.Core.Pipeline;
using Azure.Identity;
using Azure.Storage.Blobs;
using Jeffpardy;

if (args is not ([_] or [_, "--apply"]) ||
    (args[0] != "local" && (!Uri.TryCreate(args[0], UriKind.Absolute, out var uri) ||
        uri.Scheme != "https" || !uri.Host.EndsWith(".blob.core.windows.net", StringComparison.Ordinal) ||
        uri.AbsolutePath != "/room-stats" || uri.UserInfo.Length != 0 || uri.Query.Length != 0)))
{
    Console.Error.WriteLine("Usage: RoomHistoryBackfill local|https://ACCOUNT.blob.core.windows.net/room-stats [--apply]");
    return 2;
}

var apply = args.Length == 2;
var options = new BlobClientOptions();
var reads = new ReadOnlyPolicy();
if (!apply) options.AddPolicy(reads, HttpPipelinePosition.PerRetry);
try
{
    var container = args[0] == "local"
        ? new BlobServiceClient("UseDevelopmentStorage=true", options).GetBlobContainerClient("room-stats")
        : new BlobContainerClient(new Uri(args[0]), new AzureCliCredential(), options);
    var result = await new RoomHistoryStorage(container).BackfillAsync("main", apply);
    Console.WriteLine($"Games {result.Games}, recorded dates {result.RecordedDates}, recaps {result.Recaps}.");
    Console.WriteLine(apply ? $"Updated {result.Changes} games and rebuilt indexes."
        : $"Dry run. {result.Changes} games need metadata. {reads.Count} read requests.");
    return 0;
}
catch (Exception ex)
{
    // Do not include blob names, credentials, or record contents in logs.
    var reason = ex is RequestFailedException failure ? $"Storage HTTP {failure.Status}" : ex.GetType().Name;
    Console.Error.WriteLine($"Backfill incomplete ({reason}). Verify access and records before retrying.");
    return 1;
}

sealed class ReadOnlyPolicy : HttpPipelineSynchronousPolicy
{
    public int Count { get; private set; }

    public override void OnSendingRequest(HttpMessage message)
    {
        if (message.Request.Method != RequestMethod.Get && message.Request.Method != RequestMethod.Head)
            throw new InvalidOperationException("Write blocked during dry run.");
        Count++;
    }
}
