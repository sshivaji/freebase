#!/usr/bin/env python3
"""Build the default static book once; visitors never parse the source database.

Requires python-chess 1.999 (chess 1.11.2). Uses only the explicitly reusable
OOBS sample; no personal databases or parent-project imports.
"""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import sqlite3
import tempfile
import urllib.request
import zipfile
import chess

ROOT = Path(__file__).resolve().parents[1]
REV = "c22b70ac914c2d4bfce387b03761b2c656e20152"
UPSTREAM = f"https://raw.githubusercontent.com/nguyenpham/oobs/{REV}/"
SOURCE = UPSTREAM + "samples/book-mb3.54.obs.db3.zip"
SHA256 = "d2fe2176891dae17d03e3399e78fa5e99effc35d71bba43b4e43770a24736ad2"
VERSION = "millionbase-345-c22b70-v2"


def shard_id(key):
    value = 2166136261
    for b in key.encode("ascii"):
        value = ((value ^ b) * 16777619) & 0xffffffff
    return f"{value & 255:02x}"


def digest(data):
    return hashlib.sha256(data).hexdigest()


def build(archive, output):
    if digest(archive.read_bytes()) != SHA256:
        raise ValueError("MillionBase source archive checksum mismatch")
    output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="freebase-book-") as directory:
        work = Path(directory)
        with zipfile.ZipFile(archive) as zip_file:
            # Extract only this known file, ignoring platform metadata.
            with zip_file.open("book-mb3.54.obs.db3") as source, (work / "book.db3").open("wb") as target:
                import shutil
                shutil.copyfileobj(source, target)
        db = sqlite3.connect(f"file:{work / 'book.db3'}?mode=ro", uri=True)
        streams = [(work / f"{i:02x}.jsonl").open("w") for i in range(256)]
        rejected, rows, inactive = [], 0, 0
        last_fen, board, key = None, None, None
        for fen, uci, active, win, draw, loss in db.execute("SELECT FEN,Move,Active,Win,Draw,Loss FROM Book ORDER BY FEN,Move"):
            rows += 1
            if not active:
                inactive += 1
                continue
            try:
                if fen != last_fen:
                    board = chess.Board(fen)
                    if not board.is_valid():
                        raise ValueError("Invalid position")
                    key = " ".join(board.fen(en_passant="legal").split()[:4])
                    last_fen = fen
                move = chess.Move.from_uci(uci)
                if not board.is_legal(move):
                    raise ValueError("Illegal book move")
                if any(type(n) is not int or n < 0 for n in [win, draw, loss]) or not win + draw + loss:
                    raise ValueError("Invalid game counts")
                # OOBS Win/Loss refer to the player to move (records.cpp).
                # Store all results in White/Draw/Black order in Freebase.
                white, black = (win, loss) if board.turn else (loss, win)
                record = [key, uci, white, draw, black]
                streams[int(shard_id(key), 16)].write(json.dumps(record, separators=(",", ":")) + "\n")
            except ValueError as error:
                last_fen = None
                rejected.append({"fen": fen, "move": uci, "reason": str(error)})
            if rows % 250000 == 0:
                print(f"Checked {rows:,} moves", flush=True)
        db.close()
        for stream in streams:
            stream.close()

        blocks, positions, moves, root_games = {}, 0, 0, 0
        book = bytearray()
        start = " ".join(chess.STARTING_FEN.split()[:4])
        for i in range(256):
            name = f"{i:02x}"
            entries = {}
            for line in (work / f"{name}.jsonl").read_text().splitlines():
                key, uci, white, draw, black = json.loads(line)
                counts = entries.setdefault(key, {}).setdefault(uci, [0, 0, 0])
                for k, value in enumerate([white, draw, black]):
                    counts[k] += value
            data = {key: [[uci, *counts] for uci, counts in sorted(group.items(), key=lambda row: (-sum(row[1]), row[0]))]
                    for key, group in sorted(entries.items())}
            positions += len(data)
            moves += sum(map(len, data.values()))
            if start in data:
                root_games = sum(sum(row[1:]) for row in data[start])
            raw = json.dumps(data, separators=(",", ":")).encode()
            packed = gzip.compress(raw, compresslevel=9, mtime=0)
            blocks[name] = {"offset": len(book), "bytes": len(packed), "rawBytes": len(raw)}
            book.extend(packed)
        # One download; internal compressed blocks allow bounded local decoding.
        (output / "millionbase.book").write_bytes(book)
        manifest = {
            "format": 2, "version": VERSION, "name": "MillionBase 3.45",
            "description": "Opening book from the OOBS MillionBase sample",
            "source": f"https://github.com/nguyenpham/oobs/tree/{REV}",
            "sourceArchive": SOURCE, "sourceSha256": SHA256, "license": "MIT",
            "attribution": "MillionBase: Ed Schröder. OOBS book: Nguyen Pham.",
            "coverage": "Source filters: Elo 2000+, games of at least 40 plies, first 30 plies, moves seen in at least 3 games.",
            "positions": positions, "moves": moves, "rootGames": root_games,
            "sourceRows": rows, "rejectedRows": len(rejected), "inactiveRows": inactive,
            "bytes": len(book), "sha256": digest(book), "blocks": blocks,
        }
        (output / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
        (output / "validation.json").write_text(json.dumps({"checkedRows": rows, "rejected": rejected}, indent=2) + "\n")
        for remote, local in [("LICENSE", "LICENSE.txt"), ("README.md", "UPSTREAM.md")]:
            (output / local).write_bytes(urllib.request.urlopen(UPSTREAM + remote).read())
        print(json.dumps({k: v for k, v in manifest.items() if k != "blocks"}, indent=2), flush=True)


if __name__ == "__main__":
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--archive", type=Path, help="Use an already downloaded pinned source ZIP")
    args.add_argument("--output", type=Path, default=ROOT / "public/books" / VERSION)
    options = args.parse_args()
    archive = options.archive or ROOT / "node_modules/.cache/millionbase-oobs.zip"
    if not archive.exists():
        archive.parent.mkdir(parents=True, exist_ok=True)
        print("Downloading the pinned OOBS MillionBase sample…", flush=True)
        urllib.request.urlretrieve(SOURCE, archive)
    build(archive, options.output)
