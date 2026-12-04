
import json
import urllib.parse
import urllib.request
import urllib.error
import getpass

RESOURCE_ID = "9ef84268-d588-465a-a308-a864a43d0070"

GOVERNMENT_API = (
    f"https://api.data.gov.in/resource/{RESOURCE_ID}"
)

BACKEND_URL = (
    "https://kisan-setu-smart-agriculture-platform.onrender.com"
    "/api/mandi/sync-from-github"
)

LIMIT = 1000
BATCH_SIZE = 200


def fetch_page(api_key, offset):
    params = urllib.parse.urlencode({
        "api-key": api_key,
        "format": "json",
        "limit": LIMIT,
        "offset": offset
    })

    url = f"{GOVERNMENT_API}?{params}"

    request = urllib.request.Request(
        url,
        headers={"User-Agent": "KisanSetu-Mandi-Sync/1.0"}
    )

    with urllib.request.urlopen(request, timeout=60) as response:
        return json.loads(response.read().decode("utf-8"))


def upload_batch(records, secret):
    payload = json.dumps({"records": records}).encode("utf-8")

    request = urllib.request.Request(
        BACKEND_URL,
        data=payload,
        headers={
            "Content-Type": "application/json",
            "x-mandi-sync-secret": secret
        },
        method="POST"
    )

    with urllib.request.urlopen(request, timeout=120) as response:
        return json.loads(response.read().decode("utf-8"))


def main():
    print("Kisan Setu - Government Mandi Price Sync")

    api_key = getpass.getpass("Enter data.gov.in API key: ")
    secret = getpass.getpass("Enter MANDI_SYNC_SECRET: ")

    if not api_key or not secret:
        print("Error: Both secrets are required.")
        return

    offset = 0
    total_uploaded = 0

    while True:
        print(f"\nFetching records from offset {offset}...")

        data = fetch_page(api_key, offset)
        records = data.get("records", [])

        if not records:
            break

        print(f"Fetched {len(records)} records.")

        for start in range(0, len(records), BATCH_SIZE):
            batch = records[start:start + BATCH_SIZE]

            result = upload_batch(batch, secret)

            processed = result.get("processed", 0)
            total_uploaded += processed

            print(
                f"Uploaded: {processed} records | "
                f"Total processed: {total_uploaded}"
            )

        offset += len(records)

        if len(records) < LIMIT:
            break

    print("\nMandi price synchronization completed.")
    print(f"Total records processed: {total_uploaded}")


if __name__ == "__main__":
    try:
        main()
    except urllib.error.HTTPError as error:
        print(f"\nHTTP Error: {error.code}")
        print(error.read().decode("utf-8"))
    except Exception as error:
        print(f"\nSync failed: {error}")
