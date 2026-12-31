# Artist catalogue

The bundled index contains public beatmap set IDs, artist credits and titles. It is a snapshot, so an artist's page may omit releases or contain sets whose preview has since been removed. The local library, Featured Artists and OWC are handled separately.

The source is [lekdan/osu on Hugging Face](https://huggingface.co/datasets/lekdan/osu/tree/d737175d4ac4b48d4c5a03d74695dd3fabc2faa7), marked MIT. The supplement uses metadata from the public osu! pages at https://osu.ppy.sh/beatmapsets/ followed by the set ID. No media is included.

To rebuild, put `beatmaps.parquet` and `beatmap_enriched.parquet` from that snapshot in `dist/artists`. Run `scripts/artist-metadata.sql` in DuckDB from the repository root, then run `node scripts/artist-maps.cjs dist/artists/mapsets.ndjson`. Keep the supplement in `scripts/artist-supplement.json` under review when changing the snapshot. Only the resulting JSON shards and this notice ship in the player.

## MIT License

Copyright (c) lekdan

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions.

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
