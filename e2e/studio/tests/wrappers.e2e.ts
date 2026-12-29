import { expect } from 'e2e'
import { queryAsAdmin } from './support/query-as-admin.ts'

import { env } from '../env.config.js'
import { query } from '../utils/db/client.js'
import { test, withSetupCleanup } from './support/test.ts'

test.describe('Stripe', { serial: env.IS_PLATFORM }, () => {
  test('can create a stripe wrapper with schema', async ({ screen, request, ref }) => {
    const wrapperName = 'stripe_schema'
    const schemaName = 'stripe'

    await using _ = await withSetupCleanup(
      async () => {
        await query(`
          create schema if not exists extensions;

          create extension if not exists wrappers
            schema extensions
            version '0.6.2'
            cascade;
        `)
      },
      async () => {
        // Make the request in the page context so that the it can delete wrappers that belongs to supabase_admin
        await queryAsAdmin(
          request,
          ref,
          `
              drop server if exists ${wrapperName} cascade;
              delete from vault.secrets where name = '${wrapperName}_api_key_id';
              drop schema ${schemaName} cascade;`
        )
      }
    )
    await screen.navigate(`/project/${ref}/integrations/stripe_wrapper/overview`)
    await screen.getByRole('link', 'Add new wrapper', { exact: false }).click()

    await screen.getByRole('textbox', 'Server Name', { exact: false }).fill(wrapperName)
    await screen.getByRole('textbox', 'Stripe Secret Key', { exact: false }).fill('my secret')
    await screen.getByRole('radio', 'Schema', { exact: false }).click()
    await screen
      .getByRole('textbox', 'Specify a new schema to create all wrapper tables in', {
        exact: false,
      })
      .fill(schemaName)
    await screen.getByRole('button', 'Create wrapper', { exact: false }).click()
    await expect(
      screen.getByText('Successfully created Stripe foreign data wrapper', { exact: false })
    ).toBeVisible()
  })

  test('can create a stripe wrapper with tables', async ({ screen, request, ref }) => {
    const wrapperName = 'stripe_tables'
    const tableName = 'stripe_accounts'

    await using _ = await withSetupCleanup(
      async () => {
        await query(`
          create schema if not exists extensions;

          create extension if not exists wrappers
            schema extensions
            version '0.6.2'
            cascade;
        `)
      },
      async () => {
        // Make the request in the page context so that the it can delete wrappers that belongs to supabase_admin
        await queryAsAdmin(
          request,
          ref,
          `
              drop server if exists ${wrapperName} cascade;
              delete from vault.secrets where name = '${wrapperName}_api_key_id';
              drop table if exists public.${tableName};`
        )
      }
    )
    await screen.navigate(`/project/${ref}/integrations/stripe_wrapper/overview`)
    await screen.getByRole('link', 'Add new wrapper', { exact: false }).click()

    await screen.getByRole('textbox', 'Server Name', { exact: false }).fill(wrapperName)
    await screen.getByRole('textbox', 'Stripe Secret Key', { exact: false }).fill('my secret')
    await screen.getByRole('button', 'Add foreign table', { exact: false }).click()
    await screen.getByRole('combobox').click()
    await screen.getByRole('option', 'Accounts List of accounts on', { exact: false }).click()
    // The closing select takes focus back, which would interrupt the next fill
    await expect(screen.getByRole('combobox').first()).toBeFocused()
    await screen.getByRole('textbox', 'Table name', { exact: false }).fill(tableName)
    await screen.getByRole('button', 'Save', { exact: false }).click()
    await screen.getByRole('button', 'Create wrapper', { exact: false }).click()
    await expect(
      screen.getByText('Successfully created Stripe foreign data wrapper', { exact: false })
    ).toBeVisible()
  })
})

test.describe('S3 Wrapper', { serial: env.IS_PLATFORM }, () => {
  test('can create an S3 wrapper', async ({ screen, request, ref }) => {
    const wrapperName = 'test_s3_wrapper'
    const tableName = 'test_s3_wrapper_table'
    await using _ = await withSetupCleanup(
      async () => {
        await query(`
          create schema if not exists extensions;

          create extension if not exists wrappers
            schema extensions
            version '0.6.2'
            cascade;
        `)
      },
      async () => {
        // Make the request in the page context so that the it can delete wrappers that belongs to supabase_admin
        await queryAsAdmin(
          request,
          ref,
          `
              drop server if exists ${wrapperName} cascade;
              delete from vault.secrets where name = '${wrapperName}_vault_access_key_id';
              delete from vault.secrets where name = '${wrapperName}_vault_secret_access_key';
              drop table if exists public.${tableName};`
        )
      }
    )
    await screen.navigate(`/project/${ref}/integrations/s3_wrapper/overview`)
    await screen.getByRole('link', 'Add new wrapper', { exact: false }).click()

    await screen.getByRole('textbox', 'Server Name', { exact: false }).fill(wrapperName)
    await screen.getByRole('textbox', 'Access Key ID', { exact: false }).fill('s3 access id')
    await screen
      .getByRole('textbox', 'Access Key Secret', { exact: false })
      .fill('s3 access secret')
    await screen.getByRole('button', 'Add foreign table', { exact: false }).click()
    await screen.getByRole('combobox').click()
    await screen.getByRole('option', 'S3 File', { exact: false }).click()
    // The closing select takes focus back, which would interrupt the next fill
    await expect(screen.getByRole('combobox').first()).toBeFocused()
    await screen.getByRole('textbox', 'Table name', { exact: false }).fill(tableName)
    await screen.getByRole('textbox', 'URI', { exact: false }).fill('s3://bucket/s3_table.csv')
    await screen.getByRole('button', 'Add column', { exact: false }).click()
    // FIXME: Necessary because this component is somehow remounted
    await expect(async () => {
      await screen.getByRole('textbox', 'Name').fill('s3_column')
      await expect(screen.getByRole('textbox', 'Name')).toHaveValue('s3_column', { timeout: 500 })
    }).toPass()
    await screen.getByRole('button', 'Save', { exact: false }).click()
    await screen.getByRole('button', 'Create wrapper', { exact: false }).click()
    await expect(
      screen.getByText('Successfully created S3 foreign data wrapper', { exact: false })
    ).toBeVisible()
  })
})
