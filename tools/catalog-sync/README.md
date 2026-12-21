# catalog-sync

Command-line importer that pulls supplier catalogue feeds, unpacks image bundles into the staging area and writes normalised product rows for the catalogue team to review.

```sh
catalog-sync sync --supplier northwind
catalog-sync sync --supplier all --dry-run
catalog-sync list
```

Supplier endpoints and credentials are declared in `config/suppliers.json`; `${NAME}` placeholders are resolved from the environment at start-up. Run summaries are emailed to the catalogue team.

The `adapters/sftp` package is an optional transport for suppliers that publish feeds over SFTP.
