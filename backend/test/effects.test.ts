import type { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it, vi } from 'vitest';
import type { EffectPage } from '../../frontend/src/api/types.ts';
import { createApp } from '../src/app.ts';
import { createPool } from '../src/db/pool.ts';

let pool: Pool;
let app: ReturnType<typeof createApp>;

beforeAll(() => {
  pool = createPool(inject('databaseUrl'));
  app = createApp(pool, 'https://media.test');
});

afterAll(() => pool.end());

beforeEach(() => pool.query('truncate effects, media_assets restart identity cascade'));

interface NewEffect {
  slug: string;
  type?: string;
  status?: string;
  publishedAt?: string;
  breakdowns?: [software: string, difficulty: string][];
}

async function addEffect({
  slug,
  type = 'TRANSITION',
  status = 'PUBLISHED',
  publishedAt = '2026-01-01',
  breakdowns = [],
}: NewEffect) {
  const clip = await pool.query(
    `insert into media_assets (kind, playback_key, preview_key, poster_key, duration_ms, fps_num, fps_den, width, height)
     values ('CLIP', $1 || '.mp4', $1 || '-preview.mp4', $1 || '.jpg', 3000, 30000, 1001, 720, 1280)
     returning id`,
    [slug],
  );
  const effect = await pool.query(
    `insert into effects (slug, title, summary, type, status, clip_id, published_at)
     values ($1, 'Title of ' || $1, 'Test summary', $2, $3, $4, $5) returning id`,
    [slug, type, status, clip.rows[0].id, publishedAt],
  );
  for (const [software, difficulty] of breakdowns) {
    await pool.query(
      `insert into breakdowns (effect_id, software_id, difficulty)
       select $1, id, $3 from software where slug = $2`,
      [effect.rows[0].id, software, difficulty],
    );
  }
  return effect.rows[0].id as string;
}

async function slugs(query = '') {
  const response = await request(app).get(`/api/effects${query}`).expect(200);
  return (response.body as EffectPage).items.map((item) => item.slug);
}

describe('GET /api/effects', () => {
  it('returns published effects, newest first', async () => {
    await addEffect({ slug: 'older', publishedAt: '2026-01-01' });
    await addEffect({ slug: 'newer', publishedAt: '2026-02-01' });
    expect(await slugs()).toEqual(['newer', 'older']);
  });

  it.each(['DRAFT', 'IN_REVIEW', 'REMOVED'])('hides effects with status %s', async (status) => {
    await addEffect({ slug: 'hidden', status });
    expect(await slugs()).toEqual([]);
    await request(app).get('/api/effects/hidden').expect(404);
  });

  it('filters by type', async () => {
    await addEffect({ slug: 'one', type: 'TEXT' });
    await addEffect({ slug: 'two', type: 'COLOR' });
    expect(await slugs('?type=COLOR')).toEqual(['two']);
  });

  it('needs one breakdown to match both software and difficulty', async () => {
    await addEffect({
      slug: 'mixed',
      breakdowns: [
        ['capcut', 'BEGINNER'],
        ['after-effects', 'ADVANCED'],
      ],
    });
    expect(await slugs('?software=capcut')).toEqual(['mixed']);
    expect(await slugs('?difficulty=ADVANCED')).toEqual(['mixed']);
    expect(await slugs('?software=capcut&difficulty=BEGINNER')).toEqual(['mixed']);
    expect(await slugs('?software=capcut&difficulty=ADVANCED')).toEqual([]);
  });

  it('still lists all software of an effect when filtering by one', async () => {
    await addEffect({
      slug: 'both',
      breakdowns: [
        ['capcut', 'BEGINNER'],
        ['after-effects', 'ADVANCED'],
      ],
    });
    const { body } = await request(app).get('/api/effects?software=capcut').expect(200);
    expect(body.items[0].software).toEqual([
      { slug: 'after-effects', name: 'After Effects', difficulty: 'ADVANCED' },
      { slug: 'capcut', name: 'CapCut', difficulty: 'BEGINNER' },
    ]);
    expect(body.items[0].previewUrl).toBe('https://media.test/both-preview.mp4');
  });

  it('splits results into pages without repeating or skipping', async () => {
    // The same publish time on purpose: the order must still be stable.
    for (let n = 0; n < 25; n++) await addEffect({ slug: `effect-${n}` });
    const first = await request(app).get('/api/effects').expect(200);
    expect(first.body).toMatchObject({ page: 1, pageSize: 24, totalItems: 25, totalPages: 2 });
    const all = [...(await slugs('?page=1')), ...(await slugs('?page=2'))];
    expect(new Set(all).size).toBe(25);
    expect(await slugs('?page=3')).toEqual([]);
  });

  it.each(['type=NOPE', 'difficulty=easy', 'page=0', 'page=1.5', 'page=abc', 'type=TEXT&type=COLOR', "software=x'--"])(
    'rejects ?%s',
    async (query) => {
      const response = await request(app).get(`/api/effects?${query}`).expect(400);
      expect(response.body.fields).toHaveLength(1);
    },
  );
});

describe('GET /api/effects/:slug', () => {
  it('returns the clip, names, and steps in order', async () => {
    const id = await addEffect({ slug: 'full', breakdowns: [['capcut', 'BEGINNER']] });
    await pool.query(`insert into effect_names (effect_id, name) values ($1, 'first name'), ($1, 'second name')`, [id]);
    await pool.query(
      `with curve as (
         insert into media_assets (kind, image_key, width, height) values ('CURVE_IMAGE', 'curve.png', 10, 10) returning id
       ), breakdown as (
         update breakdowns set curve_image_id = (select id from curve) where effect_id = $1 returning id
       ), steps as (
         insert into breakdown_steps (breakdown_id, position, title, body, start_ms, end_ms)
         select id, n, 'Step ' || n, 'Body', (n - 1) * 1000, n * 1000
         from breakdown, unnest(array[2, 1]) as n
         returning id, position
       )
       insert into step_settings (step_id, position, name, value)
       select id, 1, 'Size', '40' from steps where position = 1`,
      [id],
    );

    const { body } = await request(app).get('/api/effects/full').expect(200);
    expect(body).toEqual({
      slug: 'full',
      title: 'Title of full',
      summary: 'Test summary',
      type: 'TRANSITION',
      placeholder: false,
      otherNames: ['first name', 'second name'],
      clip: {
        playbackUrl: 'https://media.test/full.mp4',
        posterUrl: 'https://media.test/full.jpg',
        durationMs: 3000,
        fpsNum: 30000,
        fpsDen: 1001,
        width: 720,
        height: 1280,
      },
      breakdowns: [
        {
          software: { slug: 'capcut', name: 'CapCut' },
          difficulty: 'BEGINNER',
          curveImageUrl: 'https://media.test/curve.png',
          steps: [
            { position: 1, title: 'Step 1', body: 'Body', startMs: 0, endMs: 1000, settings: [{ name: 'Size', value: '40' }] },
            { position: 2, title: 'Step 2', body: 'Body', startMs: 1000, endMs: 2000, settings: [] },
          ],
        },
      ],
    });
  });

  it.each(['missing', 'NOT%20A%20SLUG'])('answers 404 for %s', async (slug) => {
    await request(app).get(`/api/effects/${slug}`).expect(404);
  });
});

it('lists software by name', async () => {
  const { body } = await request(app).get('/api/software').expect(200);
  expect(body.map(({ name }: { name: string }) => name)).toEqual([
    'After Effects',
    'Alight Motion',
    'CapCut',
    'DaVinci Resolve',
    'Premiere Pro',
  ]);
});

it('does not show internal errors to visitors', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const broken = { query: () => Promise.reject(new Error('secret detail')) } as unknown as Pool;
  const response = await request(createApp(broken, '')).get('/api/software').expect(500);
  expect(response.text).not.toContain('secret detail');
  expect(log).toHaveBeenCalled();
  log.mockRestore();
});
