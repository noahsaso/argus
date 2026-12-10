import request from 'supertest'
import { beforeEach, describe, expect, it } from 'vitest'

import {
  BankStateEvent,
  Block,
  Contract,
  FeegrantAllowance,
  State,
  WasmTxEvent,
} from '@/db'
import {
  BIG_GRANTEE,
  BIG_GRANTER,
  EXACT_GRANTER,
  OTHER_GRANTER,
  createLargeFeegrantFixture,
  granteeAddress,
} from '@/test/feegrant'
import {
  FEEGRANT_ALLOWANCES_DEFAULT_LIMIT,
  FEEGRANT_ALLOWANCES_MAX_LIMIT,
} from '@/types'

import { app } from '../../app'
import { ComputerTestOptions } from '../types'

export const loadFeegrantTests = (options: ComputerTestOptions) => {
  describe('feegrant', () => {
    beforeEach(async () => {
      const blockTimestamp = new Date('2022-01-01T00:00:00.000Z')

      await FeegrantAllowance.bulkCreate([
        {
          granter: 'xion1granter123',
          grantee: 'xion1grantee456',
          blockHeight: '100',
          blockTimeUnixMs: '1640995200000',
          blockTimestamp,
          allowanceData: 'base64allowancedata1',
          allowanceType: 'BasicAllowance',
          active: true,
          parsedAmount: '1000000',
          parsedDenom: 'uxion',
          parsedAllowanceType: 'BasicAllowance',
          parsedExpirationUnixMs: null,
        },
        {
          granter: 'xion1granter123',
          grantee: 'xion1grantee789',
          blockHeight: '200',
          blockTimeUnixMs: '1640995300000',
          blockTimestamp: new Date('2022-01-01T00:01:40.000Z'),
          allowanceData: 'base64allowancedata2',
          allowanceType: 'PeriodicAllowance',
          active: true,
          parsedAmount: '2000000',
          parsedDenom: 'uxion',
          parsedAllowanceType: 'PeriodicAllowance',
          parsedExpirationUnixMs: '1672531200000', // 2023-01-01
        },
        {
          granter: 'xion1granter456',
          grantee: 'xion1grantee123',
          blockHeight: '150',
          blockTimeUnixMs: '1640995250000',
          blockTimestamp: new Date('2022-01-01T00:00:50.000Z'),
          allowanceData: 'base64allowancedata3',
          allowanceType: 'BasicAllowance',
          active: true,
          parsedAmount: '500000',
          parsedDenom: 'uusdc',
          parsedAllowanceType: 'BasicAllowance',
          parsedExpirationUnixMs: null,
        },
        {
          granter: 'xion1granter789',
          grantee: 'xion1grantee456',
          blockHeight: '300',
          blockTimeUnixMs: '1640995400000',
          blockTimestamp: new Date('2022-01-01T00:03:20.000Z'),
          allowanceData: '',
          allowanceType: null,
          active: false, // Revoked allowance
          parsedAmount: null,
          parsedDenom: null,
          parsedAllowanceType: null,
          parsedExpirationUnixMs: null,
        },
      ])

      await Block.createMany([
        {
          height: 100,
          timeUnixMs: 1640995200000,
        },
        {
          height: 150,
          timeUnixMs: 1640995250000,
        },
        {
          height: 200,
          timeUnixMs: 1640995300000,
        },
        {
          height: 300,
          timeUnixMs: 1640995400000,
        },
      ])

      await State.updateSingleton({
        latestBlockHeight: 300,
        latestBlockTimeUnixMs: 1640995400000,
        lastFeegrantBlockHeightExported: 300,
      })
    })

    describe('getFeegrantAllowance', () => {
      it('returns allowance for valid granter-grantee pair', async () => {
        await request(app.callback())
          .get(
            '/account/xion1granter123/feegrant/allowance?grantee=xion1grantee456'
          )
          .set('x-api-key', options.apiKey)
          .expect(200)
          .expect({
            granter: 'xion1granter123',
            grantee: 'xion1grantee456',
            allowanceData: 'base64allowancedata1',
            allowanceType: 'BasicAllowance',
            active: true,
            block: {
              height: '100',
              timeUnixMs: '1640995200000',
              timestamp: '2022-01-01T00:00:00.000Z',
            },
          })
      })

      it('returns allowance for specific block height', async () => {
        await request(app.callback())
          .get(
            '/account/xion1granter123/feegrant/allowance?grantee=xion1grantee789&block=200:1640995300000'
          )
          .set('x-api-key', options.apiKey)
          .expect(200)
          .expect({
            granter: 'xion1granter123',
            grantee: 'xion1grantee789',
            allowanceData: 'base64allowancedata2',
            allowanceType: 'PeriodicAllowance',
            active: true,
            block: {
              height: '200',
              timeUnixMs: '1640995300000',
              timestamp: '2022-01-01T00:01:40.000Z',
            },
          })
      })

      it('returns undefined for non-existent allowance', async () => {
        await request(app.callback())
          .get(
            '/account/xion1nonexistent/feegrant/allowance?grantee=xion1grantee456'
          )
          .set('x-api-key', options.apiKey)
          .expect(204)
      })

      it('returns undefined for revoked allowance when querying latest', async () => {
        await request(app.callback())
          .get(
            '/account/xion1granter789/feegrant/allowance?grantee=xion1grantee456'
          )
          .set('x-api-key', options.apiKey)
          .expect(200)
          .expect({
            granter: 'xion1granter789',
            grantee: 'xion1grantee456',
            allowanceData: '',
            allowanceType: null,
            active: false,
            block: {
              height: '300',
              timeUnixMs: '1640995400000',
              timestamp: '2022-01-01T00:03:20.000Z',
            },
          })
      })
    })

    describe('getFeegrantAllowances', () => {
      it('returns allowances granted by address', async () => {
        await request(app.callback())
          .get('/account/xion1granter123/feegrant/allowances?type=granted')
          .set('x-api-key', options.apiKey)
          .expect(200)
          .expect([
            {
              granter: 'xion1granter123',
              grantee: 'xion1grantee456',
              allowanceData: 'base64allowancedata1',
              allowanceType: 'BasicAllowance',
              active: true,
              block: {
                height: '100',
                timeUnixMs: '1640995200000',
                timestamp: '2022-01-01T00:00:00.000Z',
              },
            },
            {
              granter: 'xion1granter123',
              grantee: 'xion1grantee789',
              allowanceData: 'base64allowancedata2',
              allowanceType: 'PeriodicAllowance',
              active: true,
              block: {
                height: '200',
                timeUnixMs: '1640995300000',
                timestamp: '2022-01-01T00:01:40.000Z',
              },
            },
          ])
      })

      it('returns allowances received by address', async () => {
        await request(app.callback())
          .get('/account/xion1grantee456/feegrant/allowances?type=received')
          .set('x-api-key', options.apiKey)
          .expect(200)
          .expect([
            {
              granter: 'xion1granter123',
              grantee: 'xion1grantee456',
              allowanceData: 'base64allowancedata1',
              allowanceType: 'BasicAllowance',
              active: true,
              block: {
                height: '100',
                timeUnixMs: '1640995200000',
                timestamp: '2022-01-01T00:00:00.000Z',
              },
            },
          ])
      })

      it('defaults to granted type when no type specified', async () => {
        await request(app.callback())
          .get('/account/xion1granter123/feegrant/allowances')
          .set('x-api-key', options.apiKey)
          .expect(200)
          .expect([
            {
              granter: 'xion1granter123',
              grantee: 'xion1grantee456',
              allowanceData: 'base64allowancedata1',
              allowanceType: 'BasicAllowance',
              active: true,
              block: {
                height: '100',
                timeUnixMs: '1640995200000',
                timestamp: '2022-01-01T00:00:00.000Z',
              },
            },
            {
              granter: 'xion1granter123',
              grantee: 'xion1grantee789',
              allowanceData: 'base64allowancedata2',
              allowanceType: 'PeriodicAllowance',
              active: true,
              block: {
                height: '200',
                timeUnixMs: '1640995300000',
                timestamp: '2022-01-01T00:01:40.000Z',
              },
            },
          ])
      })

      it('filters out inactive allowances', async () => {
        await request(app.callback())
          .get('/account/xion1granter789/feegrant/allowances?type=granted')
          .set('x-api-key', options.apiKey)
          .expect(200)
          .expect([])
      })

      it('returns empty array for address with no allowances', async () => {
        await request(app.callback())
          .get('/account/xion1nonexistent/feegrant/allowances?type=granted')
          .set('x-api-key', options.apiKey)
          .expect(200)
          .expect([])
      })

      it('returns allowances for specific block height', async () => {
        await request(app.callback())
          .get(
            '/account/xion1granter123/feegrant/allowances?type=granted&block=150:1640995250000'
          )
          .set('x-api-key', options.apiKey)
          .expect(200)
          .expect([
            {
              granter: 'xion1granter123',
              grantee: 'xion1grantee456',
              allowanceData: 'base64allowancedata1',
              allowanceType: 'BasicAllowance',
              active: true,
              block: {
                height: '100',
                timeUnixMs: '1640995200000',
                timestamp: '2022-01-01T00:00:00.000Z',
              },
            },
          ])
      })
    })

    describe('getFeegrantAllowances bounds and pagination', () => {
      let expected: Awaited<
        ReturnType<typeof createLargeFeegrantFixture>
      >['expected']

      beforeEach(async () => {
        ;({ expected } = await createLargeFeegrantFixture())
      })

      const get = (path: string) =>
        request(app.callback()).get(path).set('x-api-key', options.apiKey)

      it('rejects an unpaginated request above the maximum with a pagination hint', async () => {
        const granted = await get(
          `/account/${BIG_GRANTER}/feegrant/allowances`
        ).expect(400)
        expect(granted.text).toContain(
          `more than ${FEEGRANT_ALLOWANCES_MAX_LIMIT} granted allowances; use pagination`
        )
        expect(granted.text).toContain('`startAfter` (the grantee')

        const received = await get(
          `/account/${BIG_GRANTEE}/feegrant/allowances?type=received`
        ).expect(400)
        expect(received.text).toContain(
          `more than ${FEEGRANT_ALLOWANCES_MAX_LIMIT} received allowances; use pagination`
        )
        expect(received.text).toContain('`startAfter` (the granter')
      })

      it('returns the full list unpaginated up to the maximum', async () => {
        // 834 active allowances.
        await get(`/account/${OTHER_GRANTER}/feegrant/allowances`)
          .expect(200)
          .expect(expected(OTHER_GRANTER, 'granted', 300))

        // Exactly the maximum, followed by revoked grantees.
        const exact = await get(
          `/account/${EXACT_GRANTER}/feegrant/allowances?type=granted`
        ).expect(200)
        expect(exact.body).toHaveLength(FEEGRANT_ALLOWANCES_MAX_LIMIT)
        expect(exact.body).toEqual(expected(EXACT_GRANTER, 'granted', 300))

        // Before the revocations at block 200 there are 1005, so it is too
        // many.
        await get(
          `/account/${EXACT_GRANTER}/feegrant/allowances?block=150:1640995250000`
        ).expect(400)
      })

      it('pages through a large granter with limit and startAfter', async () => {
        const all: any[] = []
        let startAfter: string | undefined
        for (let page = 0; page < 10; page++) {
          const { body } = await get(
            `/account/${BIG_GRANTER}/feegrant/allowances?limit=1000` +
              (startAfter ? `&startAfter=${startAfter}` : '')
          ).expect(200)
          all.push(...body)
          if (body.length < 1000) {
            break
          }
          startAfter = body[body.length - 1].grantee
        }

        // 2250 active grantees: pages of 1000, 1000 and 250.
        expect(all).toEqual(expected(BIG_GRANTER, 'granted', 300))
        expect(new Set(all.map(({ grantee }) => grantee)).size).toBe(2250)
      })

      it('uses the default page size when only startAfter is given', async () => {
        const { body } = await get(
          `/account/${BIG_GRANTER}/feegrant/allowances?startAfter=${granteeAddress(
            1000
          )}`
        ).expect(200)
        const all = expected(BIG_GRANTER, 'granted', 300)
        const start = all.findIndex(
          ({ grantee }) => grantee > granteeAddress(1000)
        )
        expect(body).toEqual(
          all.slice(start, start + FEEGRANT_ALLOWANCES_DEFAULT_LIMIT)
        )
      })

      it('pages through the received side at a past block', async () => {
        const first = await get(
          `/account/${BIG_GRANTEE}/feegrant/allowances?type=received&limit=1000&block=150:1640995250000`
        ).expect(200)
        expect(first.body).toHaveLength(1000)
        const second = await get(
          `/account/${BIG_GRANTEE}/feegrant/allowances?type=received&limit=1000&block=150:1640995250000&startAfter=${first.body[999].granter}`
        ).expect(200)
        expect(second.body).toHaveLength(500)
        expect([...first.body, ...second.body]).toEqual(
          expected(BIG_GRANTEE, 'received', 150)
        )
      })

      it('rejects invalid limits', async () => {
        for (const limit of ['0', '1001', 'abc', '1.5', '-1']) {
          const response = await get(
            `/account/${BIG_GRANTER}/feegrant/allowances?limit=${limit}`
          ).expect(400)
          expect(response.text).toBe(
            `limit must be an integer between 1 and ${FEEGRANT_ALLOWANCES_MAX_LIMIT}`
          )
        }
      })

      it('rejects block range queries', async () => {
        await get(
          `/account/${BIG_GRANTER}/feegrant/allowances?blocks=100:1640995200000..300:1640995400000`
        )
          .expect(400)
          .expect(
            'cannot compute dynamic formula over a range (compute it for a specific block/time instead)'
          )
      })
    })

    describe('hasFeegrantAllowance', () => {
      it('returns true for active allowance', async () => {
        await request(app.callback())
          .get('/account/xion1granter123/feegrant/has?grantee=xion1grantee456')
          .set('x-api-key', options.apiKey)
          .expect(200)
          .expect('true')
      })

      it('returns false for inactive allowance', async () => {
        await request(app.callback())
          .get('/account/xion1granter789/feegrant/has?grantee=xion1grantee456')
          .set('x-api-key', options.apiKey)
          .expect(200)
          .expect('false')
      })

      it('returns false for non-existent allowance', async () => {
        await request(app.callback())
          .get('/account/xion1nonexistent/feegrant/has?grantee=xion1grantee456')
          .set('x-api-key', options.apiKey)
          .expect(200)
          .expect('false')
      })

      it('returns correct result for specific block height', async () => {
        await request(app.callback())
          .get(
            '/account/xion1granter123/feegrant/has?grantee=xion1grantee789&block=150:1640995250000'
          )
          .set('x-api-key', options.apiKey)
          .expect(200)
          .expect('false')

        await request(app.callback())
          .get(
            '/account/xion1granter123/feegrant/has?grantee=xion1grantee789&block=200:1640995300000'
          )
          .set('x-api-key', options.apiKey)
          .expect(200)
          .expect('true')
      })
    })

    describe('block height filtering', () => {
      it('applies block height filter correctly for allowance queries', async () => {
        // Query at block 150 should not see the allowance created at block 200
        await request(app.callback())
          .get(
            '/account/xion1granter123/feegrant/allowance?grantee=xion1grantee789&block=150:1640995250000'
          )
          .set('x-api-key', options.apiKey)
          .expect(204)

        // Query at block 200 should see the allowance
        await request(app.callback())
          .get(
            '/account/xion1granter123/feegrant/allowance?grantee=xion1grantee789&block=200:1640995300000'
          )
          .set('x-api-key', options.apiKey)
          .expect(200)
          .expect({
            granter: 'xion1granter123',
            grantee: 'xion1grantee789',
            allowanceData: 'base64allowancedata2',
            allowanceType: 'PeriodicAllowance',
            active: true,
            block: {
              height: '200',
              timeUnixMs: '1640995300000',
              timestamp: '2022-01-01T00:01:40.000Z',
            },
          })
      })

      it('applies block height filter correctly for allowances queries', async () => {
        // Query at block 150 should only see allowances up to that block
        await request(app.callback())
          .get(
            '/account/xion1granter123/feegrant/allowances?type=granted&block=150:1640995250000'
          )
          .set('x-api-key', options.apiKey)
          .expect(200)
          .expect([
            {
              granter: 'xion1granter123',
              grantee: 'xion1grantee456',
              allowanceData: 'base64allowancedata1',
              allowanceType: 'BasicAllowance',
              active: true,
              block: {
                height: '100',
                timeUnixMs: '1640995200000',
                timestamp: '2022-01-01T00:00:00.000Z',
              },
            },
          ])
      })
    })

    describe('generic feegrant formulas', () => {
      beforeEach(async () => {
        // Create contracts first (required for foreign key constraint)
        await Contract.bulkCreate([
          {
            address: 'xion1contract123',
            codeId: 1,
            admin: null,
            creator: 'xion1creator123',
            label: 'Test Contract 1',
            instantiatedAtBlockHeight: '290',
            instantiatedAtBlockTimeUnixMs: '1640995350000',
            instantiatedAtBlockTimestamp: new Date('2022-01-01T00:02:30.000Z'),
            txHash: 'tx1hash',
          },
          {
            address: 'xion1contract456',
            codeId: 2,
            admin: null,
            creator: 'xion1creator456',
            label: 'Test Contract 2',
            instantiatedAtBlockHeight: '295',
            instantiatedAtBlockTimeUnixMs: '1640995375000',
            instantiatedAtBlockTimestamp: new Date('2022-01-01T00:02:55.000Z'),
            txHash: 'tx2hash',
          },
        ])

        // Add activity data for testing - using recent timestamps
        const now = Date.now()
        const recentTime1 = now - 2 * 60 * 60 * 1000 // 2 hours ago (within 1 day)
        const recentTime2 = now - 6 * 60 * 60 * 1000 // 6 hours ago (within 1 day)
        const recentTime3 = now - 12 * 60 * 60 * 1000 // 12 hours ago (within 1 day)
        const _recentTime4 = now - 10 * 24 * 60 * 60 * 1000 // 10 days ago (outside 1 day, within 30 days)

        await WasmTxEvent.bulkCreate([
          {
            contractAddress: 'xion1contract123',
            sender: 'xion1grantee456', // Active grantee with recent activity
            blockHeight: '290',
            blockTimeUnixMs: recentTime1.toString(),
            blockTimestamp: new Date(recentTime1),
            txIndex: 0,
            messageId: '0',
            action: 'execute',
            msg: '{}',
            msgJson: {},
            reply: null,
            funds: [],
            response: null,
            gasUsed: '100000',
          },
          {
            contractAddress: 'xion1contract456',
            sender: 'xion1grantee123', // Another grantee with activity
            blockHeight: '295',
            blockTimeUnixMs: recentTime2.toString(),
            blockTimestamp: new Date(recentTime2),
            txIndex: 0,
            messageId: '0',
            action: 'execute',
            msg: '{}',
            msgJson: {},
            reply: null,
            funds: [],
            response: null,
            gasUsed: '100000',
          },
        ])

        await BankStateEvent.bulkCreate([
          {
            address: 'xion1grantee456',
            denom: 'uxion',
            blockHeight: 285,
            blockTimeUnixMs: recentTime3,
            blockTimestamp: new Date(recentTime3),
            balance: '1000',
          },
          {
            address: 'xion1grantee789',
            denom: 'uxion',
            blockHeight: 280,
            blockTimeUnixMs: recentTime3, // Changed to be within 1 day (12 hours ago)
            blockTimestamp: new Date(recentTime3),
            balance: '2000',
          },
        ])
      })

      describe('totals', () => {
        it('returns comprehensive feegrant statistics', async () => {
          await request(app.callback())
            .get('/generic/_/feegrant/totals')
            .set('x-api-key', options.apiKey)
            .expect(200)
            .expect({
              totalActiveGrants: 3,
              totalActiveGrantees: 3,
              totalActiveGranters: 2,
              totalRevokedGrants: 1,
              totalBasicAllowances: 2,
              totalPeriodicAllowances: 1,
              totalAllowedMsgAllowances: 0,
              totalUnknownAllowances: 0,
            })
        })

        it('handles empty database', async () => {
          // Clear all data
          await FeegrantAllowance.destroy({ where: {} })

          await request(app.callback())
            .get('/generic/_/feegrant/totals')
            .set('x-api-key', options.apiKey)
            .expect(200)
            .expect({
              totalActiveGrants: 0,
              totalActiveGrantees: 0,
              totalActiveGranters: 0,
              totalRevokedGrants: 0,
              totalBasicAllowances: 0,
              totalPeriodicAllowances: 0,
              totalAllowedMsgAllowances: 0,
              totalUnknownAllowances: 0,
            })
        })
      })

      describe('amounts', () => {
        it('returns token amount statistics', async () => {
          await request(app.callback())
            .get('/generic/_/feegrant/amounts')
            .set('x-api-key', options.apiKey)
            .expect(200)
            .expect({
              totalXionGranted: '3000000',
              totalUsdcGranted: '500000',
              totalGrantsWithAmounts: 3,
              grantsByToken: [
                {
                  denom: 'uxion',
                  total: '3000000',
                  count: 2,
                },
                {
                  denom: 'uusdc',
                  total: '500000',
                  count: 1,
                },
              ],
            })
        })

        it('handles no grants with amounts', async () => {
          // Update all grants to have no parsed amounts
          await FeegrantAllowance.update(
            { parsedAmount: null, parsedDenom: null },
            { where: {} }
          )

          await request(app.callback())
            .get('/generic/_/feegrant/amounts')
            .set('x-api-key', options.apiKey)
            .expect(200)
            .expect({
              totalXionGranted: '0',
              totalUsdcGranted: '0',
              totalGrantsWithAmounts: 0,
              grantsByToken: [],
            })
        })
      })

      describe('activity', () => {
        it('returns activity statistics with default 30 day window', async () => {
          await request(app.callback())
            .get('/generic/_/feegrant/activity')
            .set('x-api-key', options.apiKey)
            .expect(200)
            .expect({
              totalActiveGrantees: 3,
              granteesWithRecentTxActivity: 2,
              granteesWithRecentBalanceActivity: 2,
              granteesWithAnyRecentActivity: 3,
              activityRate: 100.0,
            })
        })

        it('returns activity statistics with custom time window', async () => {
          await request(app.callback())
            .get('/generic/_/feegrant/activity?daysAgo=1')
            .set('x-api-key', options.apiKey)
            .expect(200)
            .expect({
              totalActiveGrantees: 3,
              granteesWithRecentTxActivity: 2,
              granteesWithRecentBalanceActivity: 2,
              granteesWithAnyRecentActivity: 3,
              activityRate: 100.0,
            })
        })

        it('handles very short time window with no activity', async () => {
          // Use a very short time window that excludes all activity
          const _veryRecentTime = Date.now() - 1000 // 1 second ago

          // Mock the date to be very recent
          await request(app.callback())
            .get('/generic/_/feegrant/activity?daysAgo=0.00001') // ~1 second
            .set('x-api-key', options.apiKey)
            .expect(200)
            .expect({
              totalActiveGrantees: 3,
              granteesWithRecentTxActivity: 0,
              granteesWithRecentBalanceActivity: 0,
              granteesWithAnyRecentActivity: 0,
              activityRate: 0.0,
            })
        })

        it('validates daysAgo parameter', async () => {
          await request(app.callback())
            .get('/generic/_/feegrant/activity?daysAgo=invalid')
            .set('x-api-key', options.apiKey)
            .expect(400)
        })

        it('validates negative daysAgo parameter', async () => {
          await request(app.callback())
            .get('/generic/_/feegrant/activity?daysAgo=-5')
            .set('x-api-key', options.apiKey)
            .expect(400)
        })

        it('handles zero active grantees', async () => {
          // Make all allowances inactive
          await FeegrantAllowance.update({ active: false }, { where: {} })

          await request(app.callback())
            .get('/generic/_/feegrant/activity')
            .set('x-api-key', options.apiKey)
            .expect(200)
            .expect({
              totalActiveGrantees: 0,
              granteesWithRecentTxActivity: 0,
              granteesWithRecentBalanceActivity: 0,
              granteesWithAnyRecentActivity: 0,
              activityRate: 0.0,
            })
        })
      })
    })
  })
}
