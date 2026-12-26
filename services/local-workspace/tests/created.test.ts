import { expect, test } from 'bun:test';
import { formatCreated } from '../src/extension';

test('init names the way from one model file to the code, and where its format is', () => {
  const text = formatCreated({ name: 'Shop', slug: 'shop-2', folder: '/tmp/shop' }).join('\n');
  expect(text).toContain('Created project Shop (slug shop-2) in /tmp/shop');
  expect(text.indexOf('genara install')).toBeLessThan(text.indexOf('genara model apply -f model.yaml'));
  expect(text.indexOf('genara model apply')).toBeLessThan(text.indexOf('genara pull'));
  expect(text).toContain('genara guide');
});
