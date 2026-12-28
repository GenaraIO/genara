import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import bench


class SourceTest(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.run_git('init', '-q')

    def run_git(self, *args):
        return subprocess.run(['git', '-C', str(self.root), '-c', 'user.name=t', '-c', 'user.email=t@localhost', *args], capture_output=True, text=True, check=True).stdout.strip()

    def commit(self, file):
        path = self.root / file
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(file)
        self.run_git('add', file)
        self.run_git('commit', '-qm', file)
        return self.run_git('rev-parse', '--short', 'HEAD')

    def test_folder_of_a_larger_repository(self):
        packed = self.commit('genara-oss/packages/a.ts')
        self.commit('genara-oss/benchmarks/b.py')
        self.commit('services/c.ts')
        with mock.patch.object(bench, 'REPO', self.root / 'genara-oss'):
            self.assertEqual(bench.read_source(), (packed, 'genara-oss/'))

    def test_repository_of_its_own(self):
        packed = self.commit('packages/a.ts')
        with mock.patch.object(bench, 'REPO', self.root):
            self.assertEqual(bench.read_source(), (packed, ''))


if __name__ == '__main__':
    unittest.main()
