"""Private offline index for Japanese tax law. Never executes a formula or contacts KV."""
import argparse
from collections import defaultdict
from datetime import date, datetime, timezone, timedelta
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import xml.etree.ElementTree as ET

LIMIT = 24 * 1024 * 1024  # same limit as worker.mjs
JST = timezone(timedelta(hours=9))
RULE_FIELDS = ('jurisdiction', 'tax', 'conditions', 'taxpayer', 'rate', 'base',
               'formula', 'deduction', 'exceptions', 'applies_from', 'applies_until',
               'related', 'checked_at', 'evidence', 'verification')
SCHEMA = """
CREATE TABLE IF NOT EXISTS edition(
    revision TEXT PRIMARY KEY, law TEXT NOT NULL, country TEXT NOT NULL CHECK(country='JP'),
    title TEXT NOT NULL, law_number TEXT NOT NULL, original_promulgated TEXT, promulgated TEXT, enforced TEXT,
    collected_at TEXT NOT NULL, source_key TEXT NOT NULL, sha256 TEXT NOT NULL, bytes INTEGER NOT NULL,
    status_at_collection TEXT, repeal_status TEXT, repeal_date TEXT, verification TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS provision(
    revision TEXT REFERENCES edition, section TEXT, number TEXT, label TEXT NOT NULL,
    body TEXT NOT NULL, flags TEXT NOT NULL, fingerprint TEXT NOT NULL, content_hash TEXT NOT NULL,
    PRIMARY KEY(revision,section,number));
CREATE TABLE IF NOT EXISTS annotation(
    revision TEXT NOT NULL, section TEXT NOT NULL, number TEXT NOT NULL, jurisdiction TEXT, tax TEXT, conditions TEXT,
    taxpayer TEXT, rate TEXT, base TEXT, formula TEXT, deduction TEXT, exceptions TEXT,
    applies_from TEXT, applies_until TEXT, related TEXT, checked_at TEXT, evidence TEXT,
    verification TEXT, FOREIGN KEY(revision,section,number) REFERENCES provision,
    UNIQUE(revision,section,number,evidence));
CREATE INDEX IF NOT EXISTS by_law ON edition(law,enforced);
"""


def connect(path):
    db = sqlite3.connect(path)
    db.row_factory = sqlite3.Row
    db.execute('PRAGMA foreign_keys=ON')
    db.execute('PRAGMA trusted_schema=OFF')
    db.executescript(SCHEMA)
    return db


def require(condition, message):
    if not condition:
        raise ValueError(message)


def day(value):
    require(isinstance(value, str) and date.fromisoformat(value).isoformat() == value, 'invalid date')
    return value


def jst_day(value):
    stamp = datetime.fromisoformat(value)
    require(stamp.tzinfo and stamp <= datetime.now(timezone.utc), 'unchecked timestamp')
    return stamp.astimezone(JST).date().isoformat()


def identity(law, rev):
    require(re.fullmatch('[A-Z0-9]{15}', law) and rev.startswith(law + '_')
            and re.fullmatch('[A-Z0-9_]{20,100}', rev), 'invalid identifiers')


class BoundedTree(ET.TreeBuilder):
    depth = count = 0

    def start(self, tag, attrs):
        self.depth += 1
        self.count += 1
        require(self.depth <= 96 and self.count <= 600000, 'XML complexity limit')
        return super().start(tag, attrs)

    def end(self, tag):
        self.depth -= 1
        return super().end(tag)


def words(element):
    return ''.join(t for t in element.itertext() if t.strip()).strip()


def digest(data):
    return hashlib.sha256(data).hexdigest()


def parse(raw, meta):
    """Require the existing API v2 wrapper and cross-check its immutable fields. Omit source URLs from the index."""
    law, rev, info = meta['law_id'], meta['revision_id'], meta['revision_info']
    identity(law, rev)
    require(0 < len(raw) <= LIMIT and type(meta['bytes']) is int
            and meta['bytes'] == len(raw) and digest(raw) == meta['sha256'], 'raw mismatch')
    require(info['law_revision_id'] == rev and info['law_title'] == meta['title'], 'metadata mismatch')
    jst_day(meta['collected_at'])
    for key in ('amendment_promulgate_date', 'amendment_enforcement_date'):
        if info.get(key) is not None:
            day(info[key])
    source = raw.decode('utf-8-sig')
    require(not re.search(r'<!DOCTYPE|<!ENTITY|\x00', source, re.I), 'unsafe XML')
    root = ET.fromstring(source, parser=ET.XMLParser(target=BoundedTree()))
    require(root.tag == 'law_data_response' and not any(e.tag.lower() == 'error' for e in root.iter()),
            'invalid e-Gov envelope')

    def one(path):
        found = root.findall(path)
        require(len(found) == 1, 'missing or ambiguous node')
        return found[0]

    for tag in ('law_info', 'revision_info', 'law_full_text'):
        one(tag)
    require(words(one('law_info/law_id')) == law and
            words(one('revision_info/law_revision_id')) == rev and
            words(one('revision_info/law_title')) == meta['title'], 'identity mismatch')
    for key in ('amendment_promulgate_date', 'amendment_enforcement_date'):
        require((words(one('revision_info/' + key)) or None) == info.get(key), 'date mismatch')
    for key in ('current_revision_status', 'repeal_status'):
        require(words(one('revision_info/' + key)) == info[key], 'status mismatch')
    require((words(one('revision_info/repeal_date')) or None) == info.get('repeal_date'), 'repeal mismatch')
    if info.get('repeal_date') is not None:
        day(info['repeal_date'])
    document = one('law_full_text/Law')
    require(len(list(root.iter('Law'))) == 1, 'ambiguous Law')
    require(document.get('Lang', 'ja') == 'ja', 'non-Japanese text')
    require(len(document.findall('LawNum')) == len(document.findall('LawBody')) == 1, 'invalid Law')
    body = document.find('LawBody')
    require(len(body.findall('LawTitle')) == len(body.findall('MainProvision')) == 1, 'invalid LawBody')
    number = words(document.find('LawNum'))
    require(number and words(body.find('LawTitle')) == meta['title'] and meta['title'], 'title or number')
    require(number == words(one('law_info/law_num')), 'law number mismatch')
    original = words(one('law_info/promulgation_date'))
    return number, day(original) if original else None, body


def provisions(section, element, flags=()):
    # Do not index quoted Article nodes inside AmendProvision/NewProvision as independent law.
    flags = flags + tuple(f'{element.tag}.{key}={element.get(key)}'
                          for key in ('Extract', 'Delete', 'Hide', 'Type') if key in element.attrib)
    for child in element:
        if child.tag in ('Part', 'Chapter', 'Section', 'Subsection', 'Division'):
            yield from provisions(section, child, flags)
        elif child.tag in ('Article', 'Paragraph'):
            number = child.get('Num', '')
            require(number and words(child), 'empty provision')
            article = child.tag == 'Article'
            if not article:
                number = 'P' + number
            label_tag = 'ArticleTitle' if article else 'ParagraphNum'
            label = child.find(label_tag)
            child.tail = None
            attributes = ' '.join(flags + tuple(f'{child.tag}.{key}={child.get(key)}'
                                         for key in ('Delete', 'Hide') if key in child.attrib))
            full = digest(attributes.encode() + b'\0' + ET.tostring(child, encoding='utf-8'))
            text = words(child)
            # A unique match excluding the label is only a candidate for manual review.
            child.attrib.pop('Num')
            if label is not None:
                child.remove(label)
            content = digest(ET.tostring(child, encoding='utf-8')) if words(child) else ''
            yield section, number, words(label) if label is not None else '', text, attributes, full, content


def ingest(db, meta, raw):
    number, original, body = parse(raw, meta)
    info, rev = meta['revision_info'], meta['revision_id']
    fields = (rev, meta['law_id'], 'JP', meta['title'], number, original,
              info.get('amendment_promulgate_date'), info.get('amendment_enforcement_date'),
              meta['collected_at'], 'revision:' + rev, meta['sha256'], meta['bytes'],
              info.get('current_revision_status'), info.get('repeal_status'), info.get('repeal_date'),
              'archive_hash_matched')
    with db:
        prior = db.execute('SELECT * FROM edition WHERE revision=?', (rev,)).fetchone()
        if prior:
            require(tuple(prior) == fields, 'conflicting revision')
            return {'revision': rev, 'state': 'already_indexed'}
        db.execute('INSERT INTO edition VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', fields)
        count = 0
        groups = [('main', body.find('MainProvision'))]
        for index, part in enumerate(body.findall('SupplProvision'), 1):
            groups.append((f"suppl:{index}:{part.get('AmendLawNum', '')}", part))
        for section, group in groups:
            for row in provisions(section, group):
                db.execute('INSERT INTO provision VALUES (?,?,?,?,?,?,?,?)', (rev, *row))
                count += 1
        require(count, 'no indexable provisions')
    return {'revision': rev, 'indexed': count, 'verification': fields[-1]}


def annotate(db, revision, rows):
    """Append human-reviewed data as inert text. No inferred effective or application dates."""
    require(isinstance(rows, list) and rows, 'annotation list required')
    with db:
        for row in rows:
            require(row['section'] and row['number'], 'provision required')
            require(set(row) <= set(RULE_FIELDS) | {'section', 'number'}, 'unexpected field')
            require(all(value is None or isinstance(value, str) for value in row.values()),
                    'text fields required')
            require(row['verification'] in ('pending', 'reviewed') and row['evidence'].strip(), 'no evidence')
            require(day(row['checked_at']) <= datetime.now(JST).date().isoformat(), 'future check')
            start, end = row.get('applies_from'), row.get('applies_until')
            if start is not None:
                day(start)
            if end is not None:
                require(start and day(end) > start, 'end must be exclusive')
            if row['verification'] == 'reviewed':
                require(start and all(row[k].strip() for k in ('tax', 'jurisdiction', 'conditions')),
                        'incomplete application data')
            args = (revision, row['section'], row['number'], *(row.get(k) for k in RULE_FIELDS))
            db.execute('INSERT INTO annotation VALUES (' + ','.join('?' * len(args)) + ')', args)
    return {'annotations_added': len(rows)}


def select_revision(db, history, when):
    """Choose a textual edition from history:index. This is never an applicability decision."""
    law, rows = history['law_id'], history['revisions']
    require(type(history['schema']) is int and history['schema'] == 1
            and isinstance(rows, list) and 0 < len(rows) <= 500
            and type(history['official_revision_count']) is int and len(rows) == history['official_revision_count']
            and re.fullmatch('[0-9a-f]{64}', history['source_index_sha256']), 'incomplete history')
    cutoff = jst_day(history['checked_at'])
    require(day(when) <= day(history['as_of']) == cutoff, 'after history cutoff')
    dates = {}
    for row in rows:
        rid, info = row['revision_id'], row['revision_info']
        identity(law, rid)
        start = day(row['enforcement_date'])
        require(rid not in dates and rid == info['law_revision_id']
                and start == info['amendment_enforcement_date']
                and row['promulgation_date'] == info.get('amendment_promulgate_date')
                and row['official_status'] == info['current_revision_status']
                and row['repeal_status'] == info['repeal_status'], 'inconsistent history')
        dates[rid] = start
    require(sum(r['official_status'] == 'CurrentEnforced' for r in rows) <= 1, 'multiple current editions')
    known = db.execute('SELECT * FROM edition WHERE law=?', (law,)).fetchall()
    require(known and all(dates.get(r['revision']) == r['enforced'] for r in known),
            'missing edition or incomplete history')
    start = max((d for d in dates.values() if d <= when), default=None)
    selected = [r for r in rows if r['enforcement_date'] == start]
    require(len(selected) == 1, 'missing or ambiguous effective date')
    row = selected[0]
    info = row['revision_info']
    require(row['official_status'] in ('CurrentEnforced', 'PreviousEnforced')
            and row['repeal_status'] == 'None' and not info.get('repeal_date')
            and not info.get('amendment_enforcement_comment')
            and day(row['promulgation_date']) <= start, 'unverified legal status')
    if row['official_status'] == 'PreviousEnforced':
        require(any(start < value <= cutoff for value in dates.values()), 'next date unknown')
    edition = next((r for r in known if r['revision'] == row['revision_id']), None)
    require(edition and edition['status_at_collection'] in ('CurrentEnforced', 'PreviousEnforced')
            and edition['repeal_status'] == 'None' and not edition['repeal_date']
            and edition['promulgated'] == row['promulgation_date']
            and edition['title'] == info['law_title'], 'selected edition missing or inconsistent')
    if row['official_status'] == 'CurrentEnforced':
        require(not any(start < value <= cutoff for value in dates.values()), 'contradictory current status')
    seen = set()
    for check in history.get('body_checks', []):
        rid = check['revision_id']
        require(rid in dates and rid not in seen, 'ambiguous history body check')
        seen.add(rid)
        if rid == edition['revision']:
            require(check.get('state') == 'verified_body' and check.get('sha256') == edition['sha256']
                    and type(check.get('bytes')) is int and check['bytes'] == edition['bytes'],
                    'unverified history body')
    expected = sorted(dates, key=lambda rid: (dates[rid], rid), reverse=True)[:2]
    require(seen == set(expected), 'incomplete history body checks')
    return edition['revision']


def search(db, term='', *, revision=None, number=None, section=None, offset=0, limit=25):
    require(1 <= limit <= 100 and offset >= 0, 'bad page')
    sql = """SELECT e.*, p.section, p.number, p.label, p.body, p.flags FROM provision p
             JOIN edition e USING (revision)
             WHERE (instr(p.body,?) OR instr(e.title,?) OR instr(e.law_number,?) OR EXISTS
               (SELECT 1 FROM annotation a WHERE (a.revision,a.section,a.number) =
                (p.revision,p.section,p.number) AND
                (instr(a.tax,?) OR instr(a.jurisdiction,?) OR instr(a.related,?))))"""
    params = [term] * 6
    for field, value in (('revision', revision), ('number', number), ('section', section)):
        if value is not None:
            sql += ' AND p.' + field + '=?'
            params.append(value)
    rows = []
    for row in db.execute(sql + ' ORDER BY p.rowid LIMIT ? OFFSET ?', params + [limit, offset]):
        annotations = db.execute(
            'SELECT * FROM annotation WHERE revision=? AND section=? AND number=?',
            (row['revision'], row['section'], row['number']))
        rows.append(dict(row, annotations=[dict(item) for item in annotations]))
    return rows


def diff(db, before, after):
    editions = [db.execute('SELECT * FROM edition WHERE revision=?', (rev,)).fetchone()
                for rev in (before, after)]
    require(all(editions) and editions[0]['law'] == editions[1]['law'], 'two editions of same law required')
    by_key, by_hash = [], []
    for revision in (before, after):
        keys, hashes = {}, defaultdict(list)
        for row in db.execute('SELECT section,number,fingerprint,content_hash FROM provision '
                              'WHERE revision=?', (revision,)):
            key = row['section'], row['number']
            keys[key] = row['fingerprint']
            if row['content_hash']:
                hashes[row['content_hash']].append(key)
        by_key.append(keys)
        by_hash.append(hashes)
    old, new = by_key
    previous, current = by_hash
    candidates = []
    for fingerprint, left in previous.items():
        right = current.get(fingerprint, [])
        if len(left) == len(right) == 1 and left != right and left[0][0] == right[0][0]:
            candidates.append({'from': left[0], 'to': right[0]})
    changed = {key for key in old.keys() & new.keys() if old[key] != new[key]}
    affected = changed | (old.keys() ^ new.keys())
    review = [dict(row) for row in db.execute(
        'SELECT revision,section,number,tax,jurisdiction,evidence,verification FROM annotation '
        'WHERE revision IN (?,?) ORDER BY revision,section,number,evidence', (before, after))
        if (row['section'], row['number']) in affected]
    return {'before': before, 'after': after, 'added': sorted(new.keys() - old.keys()),
            'removed': sorted(old.keys() - new.keys()), 'changed': sorted(changed),
            'annotations_to_review': review,
            'renumber_candidates': candidates, 'legal_impact': 'unverified'}


def read(path, cap=LIMIT):
    with open(path, 'rb') as stream:
        raw = stream.read(cap + 1)
    require(len(raw) <= cap, 'file too large')
    return raw


def read_json(path, cap=2 << 20):
    def unique(pairs):
        result = dict(pairs)
        require(len(result) == len(pairs), 'duplicate JSON field')
        return result
    return json.loads(read(path, cap), object_pairs_hook=unique)


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('db', type=Path)
    commands = parser.add_subparsers(dest='cmd', required=True)
    ingest_cmd = commands.add_parser('import')
    ingest_cmd.add_argument('metadata')
    ingest_cmd.add_argument('xml')
    rules = commands.add_parser('annotate')
    rules.add_argument('revision')
    rules.add_argument('annotations')
    compare = commands.add_parser('diff')
    compare.add_argument('before')
    compare.add_argument('after')
    find = commands.add_parser('search')
    find.add_argument('term', nargs='?', default='')
    for option in ('revision', 'number', 'section', 'history', 'date'):
        find.add_argument('--' + option)
    find.add_argument('--offset', type=int, default=0)
    args = parser.parse_args()
    try:
        project = Path(__file__).resolve().parents[2]
        require(not args.db.resolve().is_relative_to(project), 'private database required')
        require(args.cmd == 'import' or args.db.is_file(), 'database missing')
        db = connect(args.db)
        if args.cmd == 'import':
            result = ingest(db, read_json(args.metadata), read(args.xml))
        elif args.cmd == 'annotate':
            result = annotate(db, args.revision, read_json(args.annotations))
        elif args.cmd == 'diff':
            result = diff(db, args.before, args.after)
        else:
            rev = args.revision
            if args.history is not None or args.date is not None:
                require(args.history and args.date and rev is None, 'supply history and date together')
                rev = select_revision(db, read_json(args.history, LIMIT), args.date)
            result = {'revision_filter': rev, 'text_as_of': args.date, 'applicability': 'unverified',
                      'rows': search(db, args.term, revision=rev, number=args.number,
                                     section=args.section, offset=args.offset)}
        print(json.dumps(result, ensure_ascii=False))
    except (OSError, ValueError, LookupError, TypeError, AttributeError, OverflowError, RecursionError,
            sqlite3.Error, ET.ParseError) as exc:
        parser.exit(2, f'保留・原本と索引を要確認 ({type(exc).__name__})\n')


if __name__ == '__main__':
    main()
