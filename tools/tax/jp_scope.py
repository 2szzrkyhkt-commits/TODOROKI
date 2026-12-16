"""Read-only reconciliation of the first Japanese tax review period."""
import argparse
from datetime import datetime
import json
from pathlib import Path
import re

from jp_law import JST, day, read_json, require
from jp_progress import REV, validate

SCOPE = read_json(Path(__file__).with_suffix('.json'))
EFFECTS = ('force', 'application', 'transition')


def classify(note, start, cutoff):
    if note is None:
        return 'pending'
    require(type(note) is dict and set(note) == {*EFFECTS, 'as_of', 'basis', 'complete'},
            'incomplete assessment')
    require(type(note['complete']) is bool and type(note['basis']) is str
            and re.fullmatch(r'[A-Z][A-Z0-9-]{2,32}', note['basis']), 'invalid evidence')
    reviewed = day(note['as_of'])
    overlap = False
    for key in EFFECTS:
        periods = note[key]
        require(type(periods) is list, 'invalid list of intervals')
        for pair in periods:
            require(type(pair) is list and len(pair) == 2, 'invalid interval')
            first, until = map(day, pair)
            require(first < until, 'empty or reversed interval')
            # The review includes cutoff. Each legal interval excludes its end.
            if first <= cutoff and start < until:
                overlap = True
    if reviewed != cutoff:
        return 'pending'
    if overlap:
        return 'include'
    return 'reference' if note['complete'] else 'pending'


def reconcile(revisions, reviews, cutoff):
    start = day(SCOPE['history_start'])
    require(SCOPE['history_timezone'] == 'Asia/Tokyo' and SCOPE['retain_pre_start'] is True
            and SCOPE['history_end'] == 'review_day_inclusive', 'unsupported scope')
    require(start <= day(cutoff) <= datetime.now(JST).date().isoformat(), 'invalid review date')
    require(type(revisions) is list and all(type(r) is str and re.fullmatch(REV, r) for r in revisions)
            and len(revisions) == len(set(revisions)), 'invalid inventory')
    require(type(reviews) is dict and reviews.keys() <= set(revisions), 'unknown revision')
    groups = dict(include=[], pending=[], reference=[])
    for revision in revisions:
        groups[classify(reviews.get(revision), start, cutoff)].append(revision)
    return dict(history_start=start, as_of=cutoff, retain_all=True, revisions=groups)


def review_inventory(inventory, reviews, cutoff):
    stamp, ids = validate(inventory)
    require(day(cutoff) <= stamp.astimezone(JST).date().isoformat(), 'stale inventory')
    require(ids['revisions'] and ids['revisions'] == ids['raw']
            and {r[:15] for r in ids['revisions']} == ids['laws']
            and len(ids['revisions']) == inventory['catalog_laws'], 'inconsistent inventory')
    return reconcile(inventory['revisions'], reviews, cutoff)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('cutoff')
    parser.add_argument('inventory')
    parser.add_argument('--reviews')
    args = parser.parse_args()
    try:
        inventory = read_json(args.inventory)
        reviews = read_json(args.reviews) if args.reviews else {}
        print(json.dumps(review_inventory(inventory, reviews, args.cutoff)))
    except (OSError, ValueError, LookupError, TypeError, RecursionError, OverflowError):
        parser.exit(2, '保留・期間と確認記録を再点検してください\n')
