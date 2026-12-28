/**
 * Generated-style types for the `finance` Postgres schema.
 *
 * IMPORTANT: This file is a hand-authored BOOTSTRAP, not the real output of
 * `supabase gen types typescript`. It was written by reading the applied
 * migrations in supabase/migrations/ column-by-column, but it has not been
 * verified against the live Vitals database and may drift.
 *
 * `finance.trips` (added by 20260718000100_create_trips.sql, v1.0 of the
 * Travel-in-Calendar feature) was hand-added the same way, for the same
 * reason: no live Supabase CLI/Docker in this session (documented fallback,
 * not default practice — see docs/09-testing-strategy.md's "no live
 * Supabase in most sessions" section). Re-run `npm run db:types` once you
 * have CLI access, same as every other table here.
 *
 * v3.2.0 (20260822061100_create_notifications.sql) added
 * notification_channels/notification_rules/notification_log plus
 * remind_enabled/remind_lead_days on trips/calendar_events/
 * recurring_calendar_events the same hand-added way — this file was
 * still the only source of truth in this session, no live DB to
 * regenerate against. Applying the migration to the real Supabase
 * project and running `npm run db:types` afterward will silently
 * confirm or correct these by hand — don't skip that step.
 *
 * Replace it with the real generated file as soon as you can run:
 *
 *   npx supabase login
 *   npx supabase link --project-ref <vitals-project-ref>
 *   npm run db:types
 *
 * `npm run db:types` (see package.json) writes this exact path, so replacing
 * it is a zero-diff-format operation once you have CLI access to Vitals.
 *
 * Do not hand-maintain this file going forward (see docs/08-engineering-standards.md);
 * treat any future schema change as "write a migration, then regenerate."
 *
 * Note on numeric columns: Postgres `numeric`/`bigint` are generated here as
 * `number`, matching the Supabase CLI's default codegen behavior. This is a
 * deliberate boundary type, not the app-level representation: docs/03 and
 * docs/08 require money to be handled as fixed-precision decimal strings
 * everywhere else in the app. Convert at the boundary (see src/lib/money/,
 * to be added in Milestone 1) — never pass a raw `Row["amount"]` number into
 * arithmetic or across the API contract.
 */

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  finance: {
    Tables: {
      user_settings: {
        Row: {
          user_id: string;
          base_currency: string;
          timezone: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          base_currency?: string;
          timezone?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          base_currency?: string;
          timezone?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      institutions: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          website: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          name: string;
          website?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          website?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      accounts: {
        Row: {
          id: string;
          user_id: string;
          institution_id: string | null;
          name: string;
          account_type: Database["finance"]["Enums"]["account_type"];
          currency_code: string;
          opening_balance: number;
          opening_balance_date: string | null;
          external_reference: string | null;
          is_archived: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          institution_id?: string | null;
          name: string;
          account_type: Database["finance"]["Enums"]["account_type"];
          currency_code?: string;
          opening_balance?: number;
          opening_balance_date?: string | null;
          external_reference?: string | null;
          is_archived?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          institution_id?: string | null;
          name?: string;
          account_type?: Database["finance"]["Enums"]["account_type"];
          currency_code?: string;
          opening_balance?: number;
          opening_balance_date?: string | null;
          external_reference?: string | null;
          is_archived?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "accounts_institution_id_fkey";
            columns: ["institution_id"];
            isOneToOne: false;
            referencedRelation: "institutions";
            referencedColumns: ["id"];
          },
        ];
      };
      credit_cards: {
        Row: {
          account_id: string;
          user_id: string;
          credit_limit: number | null;
          statement_day: number | null;
          payment_due_day: number | null;
          annual_percentage_rate: number | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          account_id: string;
          user_id?: string;
          credit_limit?: number | null;
          statement_day?: number | null;
          payment_due_day?: number | null;
          annual_percentage_rate?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          account_id?: string;
          user_id?: string;
          credit_limit?: number | null;
          statement_day?: number | null;
          payment_due_day?: number | null;
          annual_percentage_rate?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "credit_cards_account_id_fkey";
            columns: ["account_id"];
            isOneToOne: true;
            referencedRelation: "accounts";
            referencedColumns: ["id"];
          },
        ];
      };
      categories: {
        Row: {
          id: string;
          user_id: string;
          parent_id: string | null;
          kind: Database["finance"]["Enums"]["category_kind"];
          name: string;
          color: string | null;
          icon: string | null;
          is_archived: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          parent_id?: string | null;
          kind: Database["finance"]["Enums"]["category_kind"];
          name: string;
          color?: string | null;
          icon?: string | null;
          is_archived?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          parent_id?: string | null;
          kind?: Database["finance"]["Enums"]["category_kind"];
          name?: string;
          color?: string | null;
          icon?: string | null;
          is_archived?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "categories_parent_id_fkey";
            columns: ["parent_id"];
            isOneToOne: false;
            referencedRelation: "categories";
            referencedColumns: ["id"];
          },
        ];
      };
      budgets: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          currency_code: string;
          period_start: string;
          period_end: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          name: string;
          currency_code?: string;
          period_start: string;
          period_end: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          currency_code?: string;
          period_start?: string;
          period_end?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      budget_lines: {
        Row: {
          id: string;
          user_id: string;
          budget_id: string;
          category_id: string;
          planned_amount: number;
          rollover_enabled: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          budget_id: string;
          category_id: string;
          planned_amount: number;
          rollover_enabled?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          budget_id?: string;
          category_id?: string;
          planned_amount?: number;
          rollover_enabled?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "budget_lines_budget_id_fkey";
            columns: ["budget_id"];
            isOneToOne: false;
            referencedRelation: "budgets";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "budget_lines_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "categories";
            referencedColumns: ["id"];
          },
        ];
      };
      recurring_transactions: {
        Row: {
          id: string;
          user_id: string;
          account_id: string;
          transfer_account_id: string | null;
          kind: Database["finance"]["Enums"]["transaction_kind"];
          amount: number;
          currency_code: string;
          payee: string | null;
          memo: string | null;
          frequency: Database["finance"]["Enums"]["recurrence_frequency"];
          interval_count: number;
          starts_on: string;
          ends_on: string | null;
          next_occurrence_on: string;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          account_id: string;
          transfer_account_id?: string | null;
          kind: Database["finance"]["Enums"]["transaction_kind"];
          amount: number;
          currency_code: string;
          payee?: string | null;
          memo?: string | null;
          frequency: Database["finance"]["Enums"]["recurrence_frequency"];
          interval_count?: number;
          starts_on: string;
          ends_on?: string | null;
          next_occurrence_on: string;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          account_id?: string;
          transfer_account_id?: string | null;
          kind?: Database["finance"]["Enums"]["transaction_kind"];
          amount?: number;
          currency_code?: string;
          payee?: string | null;
          memo?: string | null;
          frequency?: Database["finance"]["Enums"]["recurrence_frequency"];
          interval_count?: number;
          starts_on?: string;
          ends_on?: string | null;
          next_occurrence_on?: string;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "recurring_transactions_account_id_fkey";
            columns: ["account_id"];
            isOneToOne: false;
            referencedRelation: "accounts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "recurring_transactions_transfer_account_id_fkey";
            columns: ["transfer_account_id"];
            isOneToOne: false;
            referencedRelation: "accounts";
            referencedColumns: ["id"];
          },
        ];
      };
      recurring_transaction_splits: {
        Row: {
          id: string;
          user_id: string;
          recurring_transaction_id: string;
          category_id: string;
          amount: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          recurring_transaction_id: string;
          category_id: string;
          amount: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          recurring_transaction_id?: string;
          category_id?: string;
          amount?: number;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "recurring_transaction_splits_recurring_transaction_id_fkey";
            columns: ["recurring_transaction_id"];
            isOneToOne: false;
            referencedRelation: "recurring_transactions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "recurring_transaction_splits_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "categories";
            referencedColumns: ["id"];
          },
        ];
      };
      transactions: {
        Row: {
          id: string;
          user_id: string;
          account_id: string;
          transfer_account_id: string | null;
          recurring_transaction_id: string | null;
          kind: Database["finance"]["Enums"]["transaction_kind"];
          status: Database["finance"]["Enums"]["transaction_status"];
          amount: number;
          currency_code: string;
          exchange_rate: number | null;
          occurred_on: string;
          payee: string | null;
          memo: string | null;
          cycle_month: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          account_id: string;
          transfer_account_id?: string | null;
          recurring_transaction_id?: string | null;
          kind: Database["finance"]["Enums"]["transaction_kind"];
          status?: Database["finance"]["Enums"]["transaction_status"];
          amount: number;
          currency_code: string;
          exchange_rate?: number | null;
          occurred_on: string;
          payee?: string | null;
          memo?: string | null;
          cycle_month?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          account_id?: string;
          transfer_account_id?: string | null;
          recurring_transaction_id?: string | null;
          kind?: Database["finance"]["Enums"]["transaction_kind"];
          status?: Database["finance"]["Enums"]["transaction_status"];
          amount?: number;
          currency_code?: string;
          exchange_rate?: number | null;
          occurred_on?: string;
          payee?: string | null;
          memo?: string | null;
          cycle_month?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "transactions_account_id_fkey";
            columns: ["account_id"];
            isOneToOne: false;
            referencedRelation: "accounts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "transactions_transfer_account_id_fkey";
            columns: ["transfer_account_id"];
            isOneToOne: false;
            referencedRelation: "accounts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "transactions_recurring_transaction_id_fkey";
            columns: ["recurring_transaction_id"];
            isOneToOne: false;
            referencedRelation: "recurring_transactions";
            referencedColumns: ["id"];
          },
        ];
      };
      transaction_splits: {
        Row: {
          id: string;
          user_id: string;
          transaction_id: string;
          category_id: string;
          amount: number;
          memo: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          transaction_id: string;
          category_id: string;
          amount: number;
          memo?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          transaction_id?: string;
          category_id?: string;
          amount?: number;
          memo?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "transaction_splits_transaction_id_fkey";
            columns: ["transaction_id"];
            isOneToOne: false;
            referencedRelation: "transactions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "transaction_splits_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "categories";
            referencedColumns: ["id"];
          },
        ];
      };
      // Hand-added (v3.5.0) the same way every other table in this file
      // was — see this file's header disclaimer. Matches
      // supabase/migrations/20260829120000_create_cycle_starting_balances.sql.
      cycle_starting_balances: {
        Row: {
          id: string;
          user_id: string;
          cycle_month: string;
          amount: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          cycle_month: string;
          amount: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          cycle_month?: string;
          amount?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      loans: {
        Row: {
          account_id: string;
          user_id: string;
          original_principal: number;
          interest_rate: number | null;
          originated_on: string | null;
          maturity_on: string | null;
          payment_amount: number | null;
          payment_due_day: number | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          account_id: string;
          user_id?: string;
          original_principal: number;
          interest_rate?: number | null;
          originated_on?: string | null;
          maturity_on?: string | null;
          payment_amount?: number | null;
          payment_due_day?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          account_id?: string;
          user_id?: string;
          original_principal?: number;
          interest_rate?: number | null;
          originated_on?: string | null;
          maturity_on?: string | null;
          payment_amount?: number | null;
          payment_due_day?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "loans_account_id_fkey";
            columns: ["account_id"];
            isOneToOne: true;
            referencedRelation: "accounts";
            referencedColumns: ["id"];
          },
        ];
      };
      assets: {
        Row: {
          id: string;
          user_id: string;
          account_id: string | null;
          asset_type: Database["finance"]["Enums"]["asset_type"];
          name: string;
          acquired_on: string | null;
          acquisition_cost: number | null;
          currency_code: string;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          account_id?: string | null;
          asset_type: Database["finance"]["Enums"]["asset_type"];
          name: string;
          acquired_on?: string | null;
          acquisition_cost?: number | null;
          currency_code?: string;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          account_id?: string | null;
          asset_type?: Database["finance"]["Enums"]["asset_type"];
          name?: string;
          acquired_on?: string | null;
          acquisition_cost?: number | null;
          currency_code?: string;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "assets_account_id_fkey";
            columns: ["account_id"];
            isOneToOne: true;
            referencedRelation: "accounts";
            referencedColumns: ["id"];
          },
        ];
      };
      liabilities: {
        Row: {
          id: string;
          user_id: string;
          account_id: string | null;
          liability_type: Database["finance"]["Enums"]["liability_type"];
          name: string;
          original_amount: number | null;
          interest_rate: number | null;
          currency_code: string;
          due_on: string | null;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          account_id?: string | null;
          liability_type: Database["finance"]["Enums"]["liability_type"];
          name: string;
          original_amount?: number | null;
          interest_rate?: number | null;
          currency_code?: string;
          due_on?: string | null;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          account_id?: string | null;
          liability_type?: Database["finance"]["Enums"]["liability_type"];
          name?: string;
          original_amount?: number | null;
          interest_rate?: number | null;
          currency_code?: string;
          due_on?: string | null;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "liabilities_account_id_fkey";
            columns: ["account_id"];
            isOneToOne: true;
            referencedRelation: "accounts";
            referencedColumns: ["id"];
          },
        ];
      };
      securities: {
        Row: {
          id: string;
          user_id: string;
          symbol: string;
          name: string;
          exchange: string | null;
          currency_code: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          symbol: string;
          name: string;
          exchange?: string | null;
          currency_code?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          symbol?: string;
          name?: string;
          exchange?: string | null;
          currency_code?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      investment_transactions: {
        Row: {
          id: string;
          user_id: string;
          account_id: string;
          security_id: string;
          kind: Database["finance"]["Enums"]["investment_transaction_type"];
          occurred_on: string;
          quantity: number;
          unit_price: number | null;
          fees: number;
          total_amount: number;
          currency_code: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          account_id: string;
          security_id: string;
          kind: Database["finance"]["Enums"]["investment_transaction_type"];
          occurred_on: string;
          quantity: number;
          unit_price?: number | null;
          fees?: number;
          total_amount: number;
          currency_code: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          account_id?: string;
          security_id?: string;
          kind?: Database["finance"]["Enums"]["investment_transaction_type"];
          occurred_on?: string;
          quantity?: number;
          unit_price?: number | null;
          fees?: number;
          total_amount?: number;
          currency_code?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "investment_transactions_account_id_fkey";
            columns: ["account_id"];
            isOneToOne: false;
            referencedRelation: "accounts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "investment_transactions_security_id_fkey";
            columns: ["security_id"];
            isOneToOne: false;
            referencedRelation: "securities";
            referencedColumns: ["id"];
          },
        ];
      };
      attachments: {
        Row: {
          id: string;
          user_id: string;
          storage_bucket: string;
          storage_path: string;
          file_name: string;
          content_type: string | null;
          byte_size: number | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          storage_bucket?: string;
          storage_path: string;
          file_name: string;
          content_type?: string | null;
          byte_size?: number | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          storage_bucket?: string;
          storage_path?: string;
          file_name?: string;
          content_type?: string | null;
          byte_size?: number | null;
          created_at?: string;
        };
        Relationships: [];
      };
      transaction_attachments: {
        Row: {
          user_id: string;
          transaction_id: string;
          attachment_id: string;
          created_at: string;
        };
        Insert: {
          user_id?: string;
          transaction_id: string;
          attachment_id: string;
          created_at?: string;
        };
        Update: {
          user_id?: string;
          transaction_id?: string;
          attachment_id?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "transaction_attachments_transaction_id_fkey";
            columns: ["transaction_id"];
            isOneToOne: false;
            referencedRelation: "transactions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "transaction_attachments_attachment_id_fkey";
            columns: ["attachment_id"];
            isOneToOne: false;
            referencedRelation: "attachments";
            referencedColumns: ["id"];
          },
        ];
      };
      account_attachments: {
        Row: {
          user_id: string;
          account_id: string;
          attachment_id: string;
          created_at: string;
        };
        Insert: {
          user_id?: string;
          account_id: string;
          attachment_id: string;
          created_at?: string;
        };
        Update: {
          user_id?: string;
          account_id?: string;
          attachment_id?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "account_attachments_account_id_fkey";
            columns: ["account_id"];
            isOneToOne: false;
            referencedRelation: "accounts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "account_attachments_attachment_id_fkey";
            columns: ["attachment_id"];
            isOneToOne: false;
            referencedRelation: "attachments";
            referencedColumns: ["id"];
          },
        ];
      };
      asset_attachments: {
        Row: {
          user_id: string;
          asset_id: string;
          attachment_id: string;
          created_at: string;
        };
        Insert: {
          user_id?: string;
          asset_id: string;
          attachment_id: string;
          created_at?: string;
        };
        Update: {
          user_id?: string;
          asset_id?: string;
          attachment_id?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "asset_attachments_asset_id_fkey";
            columns: ["asset_id"];
            isOneToOne: false;
            referencedRelation: "assets";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "asset_attachments_attachment_id_fkey";
            columns: ["attachment_id"];
            isOneToOne: false;
            referencedRelation: "attachments";
            referencedColumns: ["id"];
          },
        ];
      };
      liability_attachments: {
        Row: {
          user_id: string;
          liability_id: string;
          attachment_id: string;
          created_at: string;
        };
        Insert: {
          user_id?: string;
          liability_id: string;
          attachment_id: string;
          created_at?: string;
        };
        Update: {
          user_id?: string;
          liability_id?: string;
          attachment_id?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "liability_attachments_liability_id_fkey";
            columns: ["liability_id"];
            isOneToOne: false;
            referencedRelation: "liabilities";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "liability_attachments_attachment_id_fkey";
            columns: ["attachment_id"];
            isOneToOne: false;
            referencedRelation: "attachments";
            referencedColumns: ["id"];
          },
        ];
      };
      travel_flights: {
        Row: {
          id: string;
          user_id: string;
          identity: string;
          details: Json;
          booking_reference: string | null;
          departure_at: string;
          arrival_at: string;
          calendar_event_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          identity: string;
          details: Json;
          booking_reference?: string | null;
          departure_at: string;
          arrival_at: string;
          calendar_event_id?: string | null;
          created_at?: string;
        };
        Update: { calendar_event_id?: string | null };
        Relationships: [];
      };
      trips: {
        Row: {
          id: string;
          user_id: string;
          destination: string;
          start_date: string;
          end_date: string;
          flight: string | null;
          traveler_names: string[];
          notes: string | null;
          // v3.2.0 — see supabase/migrations/20260822061100_create_notifications.sql.
          remind_enabled: boolean;
          remind_lead_days: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          destination: string;
          start_date: string;
          end_date: string;
          flight?: string | null;
          traveler_names?: string[];
          notes?: string | null;
          remind_enabled?: boolean;
          remind_lead_days?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          destination?: string;
          start_date?: string;
          end_date?: string;
          flight?: string | null;
          traveler_names?: string[];
          notes?: string | null;
          remind_enabled?: boolean;
          remind_lead_days?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      // start_time/remind_lead_hours hand-added (v3.2.2) — see
      // 20260822102845_add_hourly_reminders.sql.
      calendar_events: {
        Row: {
          id: string;
          user_id: string;
          title: string;
          tag: string;
          people: string[];
          start_date: string;
          end_date: string;
          start_time: string | null;
          end_time: string | null;
          notes: string | null;
          remind_enabled: boolean;
          remind_lead_days: number;
          remind_lead_hours: number | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          title: string;
          tag: string;
          people?: string[];
          start_date: string;
          end_date: string;
          start_time?: string | null;
          end_time?: string | null;
          notes?: string | null;
          remind_enabled?: boolean;
          remind_lead_days?: number;
          remind_lead_hours?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          title?: string;
          tag?: string;
          people?: string[];
          start_date?: string;
          end_date?: string;
          start_time?: string | null;
          end_time?: string | null;
          notes?: string | null;
          remind_enabled?: boolean;
          remind_lead_days?: number;
          remind_lead_hours?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      // Hand-added (v2.2.0) the same way calendar_events/trips were —
      // see this file's header disclaimer. Matches
      // supabase/migrations/20260807000100_create_recurring_calendar_events.sql;
      // smallint[] -> number[], time -> string, matching this file's
      // existing numeric/bigint -> number convention.
      // remind_lead_hours hand-added (v3.2.2) — see
      // 20260822102845_add_hourly_reminders.sql.
      recurring_calendar_events: {
        Row: {
          id: string;
          user_id: string;
          title: string;
          people: string[];
          mode: string | null;
          days_of_week: number[];
          start_time: string;
          end_time: string;
          start_date: string;
          end_date: string;
          notes: string | null;
          remind_enabled: boolean;
          remind_lead_days: number;
          remind_lead_hours: number | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          title: string;
          people?: string[];
          mode?: string | null;
          days_of_week: number[];
          start_time: string;
          end_time: string;
          start_date: string;
          end_date: string;
          notes?: string | null;
          remind_enabled?: boolean;
          remind_lead_days?: number;
          remind_lead_hours?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          title?: string;
          people?: string[];
          mode?: string | null;
          days_of_week?: number[];
          start_time?: string;
          end_time?: string;
          start_date?: string;
          end_date?: string;
          notes?: string | null;
          remind_enabled?: boolean;
          remind_lead_days?: number;
          remind_lead_hours?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      // Hand-added (v3.4.0) the same way as every other table in this
      // file — see this file's header disclaimer. Matches
      // supabase/migrations/20260823024123_create_ahaana_activities.sql.
      // remind_enabled/remind_lead_days hand-added (v3.4.0 Phase 2) —
      // see 20260823032457_add_web_push_and_ahaana_reminders.sql.
      // remind_lead_hours hand-added (v3.4.3) — see
      // 20260823105636_add_ahaana_hourly_reminders.sql.
      // alternate_weeks hand-added (v3.4.10) — see
      // 20260823200810_add_ahaana_alternate_weeks.sql.
      ahaana_activities: {
        Row: {
          id: string;
          user_id: string;
          title: string;
          category: string;
          days_of_week: number[];
          start_time: string;
          end_time: string;
          start_date: string;
          end_date: string;
          plan_notes: string | null;
          active: boolean;
          remind_enabled: boolean;
          remind_lead_days: number;
          remind_lead_hours: number | null;
          alternate_weeks: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          title: string;
          category?: string;
          days_of_week: number[];
          start_time: string;
          end_time: string;
          start_date: string;
          end_date: string;
          plan_notes?: string | null;
          active?: boolean;
          remind_enabled?: boolean;
          remind_lead_days?: number;
          remind_lead_hours?: number | null;
          alternate_weeks?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          title?: string;
          category?: string;
          days_of_week?: number[];
          start_time?: string;
          end_time?: string;
          start_date?: string;
          end_date?: string;
          plan_notes?: string | null;
          active?: boolean;
          remind_enabled?: boolean;
          remind_lead_days?: number;
          remind_lead_hours?: number | null;
          alternate_weeks?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      ahaana_activity_logs: {
        Row: {
          id: string;
          user_id: string;
          activity_id: string;
          occurrence_date: string;
          completed_at: string;
          covered_notes: string | null;
          next_notes: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          activity_id: string;
          occurrence_date: string;
          completed_at?: string;
          covered_notes?: string | null;
          next_notes?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          activity_id?: string;
          occurrence_date?: string;
          completed_at?: string;
          covered_notes?: string | null;
          next_notes?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      credit_card_statements: {
        Row: {
          id: string;
          user_id: string;
          issuer: string;
          card_type: string;
          card_last4: string;
          primary_cardholder: string;
          statement_date: string;
          billing_period_start: string;
          billing_period_end: string;
          due_date: string;
          total_amount_due: number;
          minimum_due: number;
          previous_statement_due: number;
          payments_received: number;
          purchases_debit: number;
          finance_charges: number;
          available_credit_limit: number;
          total_credit_limit: number;
          available_cash_limit: number;
          reward_points_balance: number;
          reward_points_earned: number;
          reward_points_expiring_30_days: number;
          reward_points_expiring_60_days: number;
          cashback_amount: number;
          reward_points_summary: Json;
          cashback_summary: Json;
          statement_currency: string;
          pdf_filename: string;
          statement_hash: string;
          cycle_month: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          issuer: string;
          card_type: string;
          card_last4: string;
          primary_cardholder: string;
          statement_date: string;
          billing_period_start: string;
          billing_period_end: string;
          due_date: string;
          total_amount_due: number;
          minimum_due: number;
          previous_statement_due: number;
          payments_received: number;
          purchases_debit: number;
          finance_charges: number;
          available_credit_limit: number;
          total_credit_limit: number;
          available_cash_limit: number;
          reward_points_balance?: number;
          reward_points_earned?: number;
          reward_points_expiring_30_days?: number;
          reward_points_expiring_60_days?: number;
          cashback_amount?: number;
          reward_points_summary?: Json;
          cashback_summary?: Json;
          statement_currency?: string;
          pdf_filename: string;
          statement_hash: string;
          cycle_month: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          issuer?: string;
          card_type?: string;
          card_last4?: string;
          primary_cardholder?: string;
          statement_date?: string;
          billing_period_start?: string;
          billing_period_end?: string;
          due_date?: string;
          total_amount_due?: number;
          minimum_due?: number;
          previous_statement_due?: number;
          payments_received?: number;
          purchases_debit?: number;
          finance_charges?: number;
          available_credit_limit?: number;
          total_credit_limit?: number;
          available_cash_limit?: number;
          reward_points_balance?: number;
          reward_points_earned?: number;
          reward_points_expiring_30_days?: number;
          reward_points_expiring_60_days?: number;
          cashback_amount?: number;
          reward_points_summary?: Json;
          cashback_summary?: Json;
          statement_currency?: string;
          pdf_filename?: string;
          statement_hash?: string;
          cycle_month?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      credit_card_transactions: {
        Row: {
          id: string;
          user_id: string;
          statement_id: string;
          transaction_date: string;
          transaction_time: string | null;
          description: string;
          merchant_raw: string | null;
          merchant_normalized: string | null;
          amount: number;
          currency: string;
          transaction_type: string;
          is_payment: boolean;
          is_cashback: boolean;
          is_refund: boolean;
          is_emi: boolean;
          credit_type: string | null;
          payment_reference: string | null;
          emi_merchant: string | null;
          emi_amount: number | null;
          reward_points: number | null;
          purchase_indicator_code: string | null;
          purchase_indicator_name: string | null;
          cardholder_type: string;
          cardholder_name: string;
          page_number: number;
          sequence_number: number;
          raw_text: string;
          merchant_id: string | null;
          needs_review: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          statement_id: string;
          transaction_date: string;
          transaction_time?: string | null;
          description: string;
          merchant_raw?: string | null;
          merchant_normalized?: string | null;
          amount: number;
          currency?: string;
          transaction_type: string;
          is_payment?: boolean;
          is_cashback?: boolean;
          is_refund?: boolean;
          is_emi?: boolean;
          credit_type?: string | null;
          payment_reference?: string | null;
          emi_merchant?: string | null;
          emi_amount?: number | null;
          reward_points?: number | null;
          purchase_indicator_code?: string | null;
          purchase_indicator_name?: string | null;
          cardholder_type: string;
          cardholder_name: string;
          page_number: number;
          sequence_number: number;
          raw_text: string;
          merchant_id?: string | null;
          needs_review?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          statement_id?: string;
          transaction_date?: string;
          transaction_time?: string | null;
          description?: string;
          merchant_raw?: string | null;
          merchant_normalized?: string | null;
          amount?: number;
          currency?: string;
          transaction_type?: string;
          is_payment?: boolean;
          is_cashback?: boolean;
          is_refund?: boolean;
          is_emi?: boolean;
          credit_type?: string | null;
          payment_reference?: string | null;
          emi_merchant?: string | null;
          emi_amount?: number | null;
          reward_points?: number | null;
          purchase_indicator_code?: string | null;
          purchase_indicator_name?: string | null;
          cardholder_type?: string;
          cardholder_name?: string;
          page_number?: number;
          sequence_number?: number;
          raw_text?: string;
          merchant_id?: string | null;
          needs_review?: boolean;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "credit_card_transactions_statement_id_fkey";
            columns: ["statement_id"];
            isOneToOne: false;
            referencedRelation: "credit_card_statements";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "credit_card_transactions_merchant_id_fkey";
            columns: ["merchant_id"];
            isOneToOne: false;
            referencedRelation: "merchants";
            referencedColumns: ["id"];
          },
        ];
      };
      atlas_categories: {
        Row: {
          id: string;
          user_id: string;
          category_name: string;
          parent_category_id: string | null;
          icon: string | null;
          display_order: number;
          active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          category_name: string;
          parent_category_id?: string | null;
          icon?: string | null;
          display_order?: number;
          active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          category_name?: string;
          parent_category_id?: string | null;
          icon?: string | null;
          display_order?: number;
          active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "atlas_categories_parent_category_id_fkey";
            columns: ["parent_category_id"];
            isOneToOne: false;
            referencedRelation: "atlas_categories";
            referencedColumns: ["id"];
          },
        ];
      };
      merchants: {
        Row: {
          id: string;
          user_id: string;
          merchant_name: string;
          display_name: string;
          atlas_category_id: string | null;
          atlas_subcategory_id: string | null;
          merchant_type: string | null;
          is_recurring: boolean;
          is_subscription: boolean;
          is_transfer: boolean;
          is_income: boolean;
          default_currency: string;
          website: string | null;
          logo_url: string | null;
          notes: string | null;
          confidence: number | null;
          active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          merchant_name: string;
          display_name: string;
          atlas_category_id?: string | null;
          atlas_subcategory_id?: string | null;
          merchant_type?: string | null;
          is_recurring?: boolean;
          is_subscription?: boolean;
          is_transfer?: boolean;
          is_income?: boolean;
          default_currency?: string;
          website?: string | null;
          logo_url?: string | null;
          notes?: string | null;
          confidence?: number | null;
          active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          merchant_name?: string;
          display_name?: string;
          atlas_category_id?: string | null;
          atlas_subcategory_id?: string | null;
          merchant_type?: string | null;
          is_recurring?: boolean;
          is_subscription?: boolean;
          is_transfer?: boolean;
          is_income?: boolean;
          default_currency?: string;
          website?: string | null;
          logo_url?: string | null;
          notes?: string | null;
          confidence?: number | null;
          active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "merchants_atlas_category_id_fkey";
            columns: ["atlas_category_id"];
            isOneToOne: false;
            referencedRelation: "atlas_categories";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "merchants_atlas_subcategory_id_fkey";
            columns: ["atlas_subcategory_id"];
            isOneToOne: false;
            referencedRelation: "atlas_categories";
            referencedColumns: ["id"];
          },
        ];
      };
      merchant_aliases: {
        Row: {
          id: string;
          user_id: string;
          merchant_id: string;
          alias: string;
          source_bank: string | null;
          confidence: number | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          merchant_id: string;
          alias: string;
          source_bank?: string | null;
          confidence?: number | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          merchant_id?: string;
          alias?: string;
          source_bank?: string | null;
          confidence?: number | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "merchant_aliases_merchant_id_fkey";
            columns: ["merchant_id"];
            isOneToOne: false;
            referencedRelation: "merchants";
            referencedColumns: ["id"];
          },
        ];
      };
      intel_insights: {
        Row: {
          user_id: string;
          insight_text: string;
          generated_at: string;
        };
        Insert: {
          user_id: string;
          insight_text: string;
          generated_at?: string;
        };
        Update: {
          user_id?: string;
          insight_text?: string;
          generated_at?: string;
        };
        Relationships: [];
      };
      // Hand-added (v3.2.0) the same way as every other table in this
      // file — see the header disclaimer. Matches
      // supabase/migrations/20260822061100_create_notifications.sql.
      notification_channels: {
        Row: {
          id: string;
          user_id: string;
          channel_type: Database["finance"]["Enums"]["notification_channel_type"];
          is_enabled: boolean;
          config: Json;
          verified_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          channel_type: Database["finance"]["Enums"]["notification_channel_type"];
          is_enabled?: boolean;
          config?: Json;
          verified_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          channel_type?: Database["finance"]["Enums"]["notification_channel_type"];
          is_enabled?: boolean;
          config?: Json;
          verified_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      notification_rules: {
        Row: {
          id: string;
          user_id: string;
          event_type: Database["finance"]["Enums"]["notification_event_type"];
          lead_time_days: number;
          is_enabled: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          event_type: Database["finance"]["Enums"]["notification_event_type"];
          lead_time_days: number;
          is_enabled?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          event_type?: Database["finance"]["Enums"]["notification_event_type"];
          lead_time_days?: number;
          is_enabled?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      // lead_time_unit hand-added (v3.2.2) — see
      // 20260822102845_add_hourly_reminders.sql.
      work_daily_digest_deliveries: {
        Row: {
          user_id: string;
          day_ist: string;
          status: "sending" | "sent" | "failed" | "uncertain";
          claimed_at: string;
          finished_at: string | null;
          provider_message_id: string | null;
        };
        Insert: { user_id: string; day_ist: string };
        Update: {
          status?: "sent" | "failed" | "uncertain";
          finished_at?: string;
          provider_message_id?: string | null;
        };
        Relationships: [];
      };
      weekly_infographic_deliveries: {
        Row: {
          user_id: string;
          week_start: string;
          image_base64: string;
          caption: string;
          status: string;
          created_at: string;
          claimed_at: string | null;
          finished_at: string | null;
          provider_message_id: string | null;
        };
        Insert: {
          user_id: string;
          week_start: string;
          image_base64: string;
          caption: string;
          status?: string;
          created_at?: string;
          claimed_at?: string | null;
          finished_at?: string | null;
          provider_message_id?: string | null;
        };
        Update: Partial<Database["finance"]["Tables"]["weekly_infographic_deliveries"]["Insert"]>;
        Relationships: [];
      };
      atlas_home_priorities: {
        Row: { user_id: string; generated_at: string; day_from: string; day_through: string; report: string };
        Insert: { user_id: string; generated_at: string; day_from: string; day_through: string; report: string };
        Update: { generated_at?: string; day_from?: string; day_through?: string; report?: string };
        Relationships: [];
      };
      personal_assistant_reminders: {
        Row: {
          id: string;
          user_id: string;
          chat_id: string;
          telegram_user_id: string;
          message_id: number;
          message: string;
          due_at: string;
          status: string;
          claimed_at: string | null;
          finished_at: string | null;
          provider_message_id: string | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          chat_id: string;
          telegram_user_id: string;
          message_id: number;
          message: string;
          due_at: string;
          status?: string;
          claimed_at?: string | null;
          finished_at?: string | null;
          provider_message_id?: string | null;
        };
        Update: {
          status?: string;
          finished_at?: string | null;
          provider_message_id?: string | null;
        };
        Relationships: [];
      };
      personal_assistant_state: {
        Row: {
          chat_id: string; telegram_user_id: string; last_message_id: number;
          lease_until: string; budget_day: string; requests: number;
          quota_until: string | null;
          preferences: Json; context: Json; context_expires: string | null;
        };
        Insert: {
          chat_id: string; telegram_user_id: string; last_message_id: number;
          lease_until: string; budget_day: string; requests: number;
          preferences?: Json; context?: Json; context_expires?: string | null;
        };
        Update: {
          preferences?: Json; context?: Json; context_expires?: string | null;
          lease_until?: string; quota_until?: string | null;
        };
        Relationships: [];
      };
      school_mail_reports: {
        Row: {
          user_id: string; window_start: string; window_end: string;
          status: string; report: string | null; target: string | null;
          chunks: string[]; sent_parts: number; delivery_ids: string[];
          error: string | null; created_at: string; updated_at: string;
        };
        Insert: {
          user_id: string; window_start: string; window_end: string; status: string;
          report?: string | null; target?: string | null; chunks?: string[];
          sent_parts?: number; delivery_ids?: string[]; error?: string | null;
          created_at?: string; updated_at?: string;
        };
        Update: {
          status?: string; report?: string | null; target?: string | null;
          chunks?: string[]; sent_parts?: number; delivery_ids?: string[];
          error?: string | null; updated_at?: string;
        };
        Relationships: [];
      };
      notification_log: {
        Row: {
          id: string;
          user_id: string;
          event_type: Database["finance"]["Enums"]["notification_event_type"];
          event_key: string;
          lead_time_days: number;
          lead_time_unit: string;
          channel_type: Database["finance"]["Enums"]["notification_channel_type"];
          status: Database["finance"]["Enums"]["notification_status"];
          provider_message_id: string | null;
          error: string | null;
          sent_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          event_type: Database["finance"]["Enums"]["notification_event_type"];
          event_key: string;
          lead_time_days: number;
          lead_time_unit?: string;
          channel_type: Database["finance"]["Enums"]["notification_channel_type"];
          status: Database["finance"]["Enums"]["notification_status"];
          provider_message_id?: string | null;
          error?: string | null;
          sent_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          event_type?: Database["finance"]["Enums"]["notification_event_type"];
          event_key?: string;
          lead_time_days?: number;
          lead_time_unit?: string;
          channel_type?: Database["finance"]["Enums"]["notification_channel_type"];
          status?: Database["finance"]["Enums"]["notification_status"];
          provider_message_id?: string | null;
          error?: string | null;
          sent_at?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      import_travel_flights: {
        Args: { p_user_id: string; p_flights: Json };
        Returns: number;
      };
      atlas_work_read: {
        Args: { p_user_id: string; p_kind: string; p_terms?: string[]; p_limit?: number; p_offset?: number; p_status?: string; p_priority?: number };
        Returns: Json;
      };
      atlas_work_edit_action: {
        Args: { p_user_id: string; p_record_key: string; p_expected: string | null; p_patch: Json; p_source: string };
        Returns: Json;
      };
      claim_atlas_home_priorities: {
        Args: { p_chat_id: string; p_telegram_user_id: string };
        Returns: Json;
      };
      claim_personal_assistant_request: {
        Args: { p_chat_id: string; p_telegram_user_id: string; p_message_id: number };
        Returns: Json;
      };
      enqueue_pa_reminder: {
        Args: {
          p_user_id: string;
          p_chat_id: string;
          p_telegram_user_id: string;
          p_message_id: number;
          p_message: string;
          p_due_at: string;
        };
        Returns: string;
      };
      claim_pa_reminder: {
        Args: { p_user_id: string; p_chat_id: string; p_telegram_user_id: string };
        Returns: { id: string; message: string }[];
      };
      expire_school_mail_reports: {
        Args: { p_user_id: string };
        Returns: number;
      };
    };
    Enums: {
      account_type:
        | "checking"
        | "savings"
        | "cash"
        | "credit_card"
        | "investment"
        | "loan"
        | "asset"
        | "liability";
      category_kind: "income" | "expense";
      transaction_kind: "income" | "expense" | "transfer" | "adjustment";
      transaction_status: "pending" | "posted" | "void";
      recurrence_frequency:
        "daily" | "weekly" | "monthly" | "quarterly" | "yearly";
      asset_type: "real_estate" | "vehicle" | "valuable" | "other";
      liability_type: "personal" | "tax" | "medical" | "other";
      investment_transaction_type:
        "buy" | "sell" | "dividend" | "interest" | "fee" | "split";
      // Hand-added (v3.2.0) the same way as every other table below —
      // see this file's header disclaimer. Matches
      // supabase/migrations/20260822061100_create_notifications.sql.
      // notification_event_type's 4th member, school_calendar_event,
      // added v3.2.1 — see
      // 20260822095409_add_school_calendar_event_notification_type.sql.
      // notification_channel_type's 2nd member, web_push, added
      // v3.4.0 Phase 2 — see
      // 20260823032457_add_web_push_and_ahaana_reminders.sql.
      notification_channel_type: "telegram" | "web_push";
      // notification_event_type's 6th member, ahaana_weekly_report,
      // added v3.4.0 Phase 3 — see
      // 20260823041400_add_ahaana_weekly_report_event_type.sql.
      notification_event_type:
        | "calendar_event"
        | "trip"
        | "recurring_calendar_event"
        | "school_calendar_event"
        | "ahaana_activity"
        | "ahaana_weekly_report";
      notification_status: "sent" | "failed";
    };
    CompositeTypes: Record<string, never>;
  };
};
