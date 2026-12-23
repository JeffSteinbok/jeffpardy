using Azure.Identity;
using Azure.Storage.Blobs;
using Jeffpardy;

if (args is not ([_] or [_, "--apply"]) ||
    (args[0] != "local" && (!Uri.TryCreate(args[0], UriKind.Absolute, out var uri) ||
        uri.Scheme != "https" || uri.AbsolutePath != "/room-stats" || uri.Query.Length != 0)))
{
    Console.Error.WriteLine("Usage: RoomHistoryBackfill local|https://ACCOUNT.blob.core.windows.net/room-stats [--apply]");
    return 2;
}

var container = args[0] == "local"
    ? new BlobServiceClient("UseDevelopmentStorage=true").GetBlobContainerClient("room-stats")
    : new BlobContainerClient(new Uri(args[0]), new DefaultAzureCredential());
var apply = args.Length == 2;
var count = await new RoomHistoryStorage(container).BackfillAsync("main", apply);
Console.WriteLine(apply ? $"Updated {count} games and rebuilt indexes." : $"Dry run. {count} games need metadata.");
return 0;
