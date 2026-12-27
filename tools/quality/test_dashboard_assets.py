"""Guard the boundary between the private command centre and the public site."""
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import audit


class DashboardAssetsTest(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root = Path(work.name)
        self.page = self.root / audit.DASHBOARD
        self.page.parent.mkdir(parents=True)
        self.server = self.page.with_name('server.py')
        self.page.write_text('<link rel="stylesheet" href="/ui.css"><script src="/ui.js"></script>')
        self.routes = {'/': ('dashboard.html', 'text/html'), '/ui.css': ('ui.css', 'text/css'),
                       '/ui.js': ('ui.js', 'text/javascript')}
        self.server.write_text('ASSETS = ' + repr(self.routes) + '\nraise AssertionError')
        for name in ('ui.css', 'ui.js'):
            self.page.with_name(name).write_text('/* test */')
        (self.root / 'assets').mkdir()
        (self.root / 'assets/pdf-catalog.json').write_text('{}')

    def inspect(self):
        seen = set()

        def probe(url):
            seen.add(url)
            return {'url': url, 'status': 200, 'final_url': url}

        with patch.object(audit, 'ROOT', self.root), patch.object(audit, 'request', probe), \
             patch.object(audit.subprocess, 'check_output', return_value='fixture'):
            report = audit.run('daily', self.root / 'results', live=True)
        row = next(item for item in report['items'] if item['id'] == 'TQ18')
        return row, seen

    def test_private_assets_have_local_evidence_only(self):
        row, seen = self.inspect()
        self.assertFalse(row['errors'])
        self.assertTrue({audit.BASE + 'ui.css', audit.BASE + 'ui.js'}.isdisjoint(seen))
        checked = [v['route'] for v in row['evidence'] if v.get('mapped') and v.get('nonempty_file')]
        self.assertCountEqual(checked, ['/ui.css', '/ui.js'])

    def test_public_references_to_the_same_paths_are_still_checked(self):
        (self.root / 'index.html').write_text(self.page.read_text())
        row, seen = self.inspect()
        for route in ('/ui.css', '/ui.js'):
            self.assertIn(['index.html', route], row['errors'])
            self.assertIn(audit.BASE + route[1:], seen)

    def test_missing_and_empty_local_files_fail(self):
        self.page.with_name('ui.css').unlink()
        self.page.with_name('ui.js').write_bytes(b'')
        row, _ = self.inspect()
        self.assertCountEqual([e[1] for e in row['errors']], ['/ui.css', '/ui.js'])

    def test_missing_route_and_wrong_mime_fail(self):
        del self.routes['/ui.js']
        self.routes['/ui.css'] = ('ui.css', 'text/plain')
        self.server.write_text('ASSETS = ' + repr(self.routes))
        row, _ = self.inspect()
        self.assertCountEqual([e[1] for e in row['errors']], ['/ui.css', '/ui.js'])

    def test_unreadable_route_map_and_missing_tag_fail(self):
        self.server.write_text('ASSETS = build_routes()')
        row, _ = self.inspect()
        self.assertIn([audit.DASHBOARD, 'unreadable local asset map'], row['errors'])
        self.server.write_text('ASSETS = ' + repr(self.routes))
        self.page.write_text('<script src="/ui.js"></script>')
        row, _ = self.inspect()
        self.assertEqual([e[1] for e in row['errors']], ['/ui.css'])

    def test_no_global_exception_for_other_tags(self):
        self.page.write_text(self.page.read_text() + '<a href="/ui.css">copy</a>')
        row, seen = self.inspect()
        self.assertIn([audit.DASHBOARD, '/ui.css'], row['errors'])
        self.assertIn(audit.BASE + 'ui.css', seen)
