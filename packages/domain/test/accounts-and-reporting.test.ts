import { describe, expect, it } from 'vitest';
import {
  bucketKey,
  categoryPath,
  csvCell,
  descendantCategoryIds,
  DomainError,
  hasPermission,
  lockUntilAfterFailure,
  parseReportRange,
  passwordPolicyViolations,
  renderNotification,
  retryDelayMs,
  slugify,
  summarizeSales,
  toCsv,
  type Category,
} from '../src/index.ts';

describe('roles and permissions', () => {
  it('grants no back-office permissions to customers', () => {
    expect(hasPermission('customer', 'orders:read_all')).toBe(false);
  });
  it('separates merchandising from order handling', () => {
    expect(hasPermission('merchandiser', 'catalog:write')).toBe(true);
    expect(hasPermission('merchandiser', 'orders:manage')).toBe(false);
    expect(hasPermission('support', 'returns:decide')).toBe(true);
    expect(hasPermission('support', 'users:manage')).toBe(false);
    expect(hasPermission('ops_admin', 'users:manage')).toBe(true);
  });
});

describe('password policy', () => {
  it('requires length and rejects trivial passwords', () => {
    expect(passwordPolicyViolations('short', 'pat@example.test')).toContain('must be at least 12 characters');
    expect(passwordPolicyViolations('aaaaaaaaaaaaaaa', 'pat@example.test')).toContain('must not be a single repeated character');
    expect(passwordPolicyViolations('jordan-rivers-2026!', 'jordan@example.test')).toContain('must not contain your email name');
    expect(passwordPolicyViolations('correct horse battery', 'pat@example.test')).toEqual([]);
  });

  it('locks accounts after repeated failures', () => {
    const now = new Date('2026-01-01T00:00:00Z');
    expect(lockUntilAfterFailure(4, now)).toBeNull();
    expect(lockUntilAfterFailure(5, now)?.toISOString()).toBe('2026-01-01T00:15:00.000Z');
  });
});

describe('catalog helpers', () => {
  it('slugifies names', () => {
    expect(slugify('  Café Crème — Large Mug!! ')).toBe('cafe-creme-large-mug');
    expect(() => slugify('!!!')).toThrow(DomainError);
  });

  const cats: Category[] = [
    { id: 'root', slug: 'r', name: 'Root', description: '', parentId: null, sortOrder: 0 },
    { id: 'kid', slug: 'k', name: 'Kid', description: '', parentId: 'root', sortOrder: 0 },
    { id: 'grandkid', slug: 'g', name: 'Grandkid', description: '', parentId: 'kid', sortOrder: 0 },
  ];

  it('builds breadcrumbs and descendant sets', () => {
    const byId = new Map(cats.map((c) => [c.id, c]));
    expect(categoryPath('grandkid', byId).map((c) => c.id)).toEqual(['root', 'kid', 'grandkid']);
    expect(descendantCategoryIds('root', cats).sort()).toEqual(['grandkid', 'kid', 'root']);
  });

  it('detects category cycles', () => {
    const cyclic = new Map([
      ['a', { ...cats[0]!, id: 'a', parentId: 'b' }],
      ['b', { ...cats[0]!, id: 'b', parentId: 'a' }],
    ]);
    expect(() => categoryPath('a', cyclic)).toThrow(/cycle/);
  });
});

describe('notifications', () => {
  it('renders templates with money formatting', () => {
    const n = renderNotification('order_confirmed', { orderNumber: 'CH-100001', total: 4599 });
    expect(n.subject).toBe('Order CH-100001 confirmed');
    expect(n.body).toContain('$45.99');
  });

  it('neutralises control characters in payload values', () => {
    const n = renderNotification('welcome', { firstName: 'Sam\r\nBcc: x' });
    expect(n.subject).toBe('Welcome to CommerceHub, Sam Bcc: x');
  });

  it('requires all template fields', () => {
    expect(() => renderNotification('order_shipped', { orderNumber: 'CH-1' })).toThrow(/shippingMethod/);
  });

  it('backs off exponentially with a cap', () => {
    expect(retryDelayMs(1)).toBe(60_000);
    expect(retryDelayMs(3)).toBe(240_000);
    expect(retryDelayMs(20)).toBe(3_600_000);
  });
});

describe('reporting', () => {
  it('parses inclusive ranges and enforces limits', () => {
    const r = parseReportRange('2026-01-01', '2026-01-31');
    expect(r.to.toISOString()).toBe('2026-02-01T00:00:00.000Z');
    expect(() => parseReportRange('2026-02-01', '2026-01-01')).toThrow(DomainError);
    expect(() => parseReportRange('2025-01-01', '2026-06-01')).toThrow(/exceed/);
    expect(() => parseReportRange('01/02/2026', '2026-01-01')).toThrow(/YYYY-MM-DD/);
  });

  it('buckets by ISO week starting Monday', () => {
    expect(bucketKey('2026-06-14T10:00:00Z', 'week')).toBe('2026-06-08'); // Sunday -> previous Monday
    expect(bucketKey('2026-06-15T10:00:00Z', 'week')).toBe('2026-06-15');
    expect(bucketKey('2026-06-15T10:00:00Z', 'month')).toBe('2026-06');
  });

  it('summarises sales per bucket', () => {
    const rows = summarizeSales(
      [
        { placedAt: '2026-06-01T01:00:00Z', totalMinor: 1000, discountMinor: 100, refundedMinor: 0 },
        { placedAt: '2026-06-01T05:00:00Z', totalMinor: 3001, discountMinor: 0, refundedMinor: 1000 },
        { placedAt: '2026-06-02T05:00:00Z', totalMinor: 500, discountMinor: 0, refundedMinor: 0 },
      ],
      'day',
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ orders: 2, grossMinor: 4001, refundMinor: 1000, netMinor: 3001, averageOrderMinor: 2001 });
  });

  it('escapes CSV and neutralises spreadsheet formulas', () => {
    expect(csvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(csvCell('@cmd')).toBe("'@cmd");
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell(-42)).toBe('-42');
    expect(toCsv(['a', 'b'], [[1, null]])).toBe('a,b\r\n1,\r\n');
  });
});
