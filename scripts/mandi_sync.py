
import json
import os
import sys
import time
import urllib.parse
import urllib.request
import urllib.error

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
MAX_RETRIES = 5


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

    with urllib.request.urlopen(request, timeout=180) as response:
        return json.loads(response.read().decode("utf-8"))


def retry_operation(operation, *args):
    for attempt in range(1, MAX_RETRIES + 1):
        try:
            return operation(*args)
        except Exception:
            if attempt == MAX_RETRIES:
                raise

            print(f"Attempt {attempt} failed. Retrying...")
            time.sleep(min(15 * (2 ** (attempt - 1)), 60))


def main():
    print("Kisan Setu - Automatic Government Mandi Price Sync")

    api_key = os.environ.get("DATA_GOV_API_KEY")
    secret = os.environ.get("MANDI_SYNC_SECRET")

    if not api_key or not secret:
        raise RuntimeError(
            "DATA_GOV_API_KEY or MANDI_SYNC_SECRET is missing."
        )

    offset = 0
    total_uploaded = 0

    while True:
        print(f"\nFetching records from offset {offset}...")

        data = retry_operation(fetch_page, api_key, offset)
        records = data.get("records", [])

        if not records:
            print("No more records available.")
            break

        print(f"Fetched {len(records)} records.")

        for start in range(0, len(records), BATCH_SIZE):
            batch = records[start:start + BATCH_SIZE]

            result = retry_operation(upload_batch, batch, secret)

            processed = result.get("processed", 0)
            total_uploaded += processed

            print(
                f"Uploaded: {processed} | "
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
    except Exception as error:
        print(f"\nSync failed: {error}")
        sys.exit(1)
