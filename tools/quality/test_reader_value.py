"""Offline editorial checks for the existing quality workflow. No external requests."""
from pathlib import Path
import hashlib
import json
import re
import unittest
from urllib.parse import unquote, urlsplit
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parents[2]


def read(name):
    return (ROOT / name).read_text(encoding="utf-8")


class ReaderValue(unittest.TestCase):
    def test_public_pdf_register(self):
        rows = json.loads(read('assets/source-register.json'))['pdfs']
        published = {r['file']: r for r in rows if not r.get('withheld')}
        self.assertEqual(len(set(r['file'] for r in rows)), len(rows))
        urls = {unquote(urlsplit(x.text).path) for x in ElementTree.parse(
            ROOT / 'sitemap-pdfs.xml').iter() if x.tag.endswith('}loc') or x.tag == 'loc'}
        self.assertTrue(urls)
        self.assertFalse(urls - set(published))
        catalog = json.loads(read('assets/pdf-catalog.json'))
        self.assertFalse(set(catalog) - {r['file'] for r in rows})
        self.assertFalse(urls & {r['file'] for r in rows if r.get('withheld')})
        for name, row in published.items():
            with self.subTest(name=name):
                self.assertTrue(name.startswith('/pdf/'))
                self.assertNotIn('..', Path(name).parts)
                self.assertEqual(hashlib.sha256((ROOT / name[1:]).read_bytes()).hexdigest(), row['sha256'])
                self.assertTrue(row['status'].strip())
        for r in rows:
            if r.get('checked') == '2026-12-16':
                self.assertEqual(r['sourceUrls'], [])

    def test_worked_examples(self):
        cases = {'index': ('profit', '7.3%'), 'us-equity': ('units', '1,000＝50'),
                 'current-affairs': ('visits', '1.2%'), 'price-value': ('margin', '66.7%'),
                 'ko/price-value': ('margin', '66.7%'), 'financial-literacy/index': ('reserve', '11万6,000円')}
        for path, (key, answer) in cases.items():
            body = read(path + '.html').split('id="case-' + key + '"', 1)[1].split('</section>', 1)[0]
            self.assertIn('<details><summary>', body)
            self.assertIn(answer, body)
            self.assertNotRegex(body, r'https?:|href="//|<script|sponsored')
        self.assertEqual(round(8 / 110 * 100, 1), 7.3)
        self.assertEqual((95000 - 45000) / 1000 - (120 - 80), 10)
        self.assertEqual(920 * 1100, 1012000)
        self.assertEqual(round(800 / 1200 * 100, 1), 66.7)
        self.assertEqual(100000 + 20000 * 80 // 100, 116000)

    def test_static_earnings_are_current(self):
        home = read('index.html')
        items = home.split('id="home-article-catalog">', 1)[1].split('</div>', 1)[0]
        dated = re.findall(r'<a href="(/[-a-z0-9]+)" class="card-link" data-earnings-analysis>'
                           r'(?:(?!</a>).)*?<time datetime="([0-9-]+)"', items, re.S)
        ranked = sorted(dated, key=lambda entry: entry[1], reverse=True)
        picks = home.split('<ul class="earnings-picks-list">', 1)[1].split('</ul>', 1)[0]
        self.assertGreaterEqual(len(ranked), 3)
        self.assertEqual(re.findall('href="([^"]+)"', picks), list(dict.fromkeys(u for u, _ in ranked))[:3])

    def test_intro_lesson_sequence_and_comparison(self):
        article = read('investment.html')
        self.assertEqual(re.findall(r'<h2[^>]*>([0-9]+)\.', article), [f'{n:02d}' for n in range(1, 8)])
        self.assertIn('1,200÷120＝10倍', article)
        self.assertIn('1,200÷80＝15倍', article)
        self.assertEqual(1200 / (120 - 40), 15)
