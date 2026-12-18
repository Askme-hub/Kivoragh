export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      addresses: {
        Row: {
          address: string
          city: string
          created_at: string
          delivery_type: string
          full_name: string
          id: string
          is_default: boolean
          label: string | null
          latitude: number | null
          longitude: number | null
          notes: string | null
          phone: string
          pickup_station: string | null
          region: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          address: string
          city: string
          created_at?: string
          delivery_type?: string
          full_name: string
          id?: string
          is_default?: boolean
          label?: string | null
          latitude?: number | null
          longitude?: number | null
          notes?: string | null
          phone: string
          pickup_station?: string | null
          region: string
          updated_at?: string
          user_id: string
        }
        Update: {
          address?: string
          city?: string
          created_at?: string
          delivery_type?: string
          full_name?: string
          id?: string
          is_default?: boolean
          label?: string | null
          latitude?: number | null
          longitude?: number | null
          notes?: string | null
          phone?: string
          pickup_station?: string | null
          region?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      banners: {
        Row: {
          created_at: string
          cta_label: string | null
          id: string
          image_url: string
          is_active: boolean
          link_url: string | null
          sort_order: number
          subtitle: string | null
          title: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          cta_label?: string | null
          id?: string
          image_url: string
          is_active?: boolean
          link_url?: string | null
          sort_order?: number
          subtitle?: string | null
          title?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          cta_label?: string | null
          id?: string
          image_url?: string
          is_active?: boolean
          link_url?: string | null
          sort_order?: number
          subtitle?: string | null
          title?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      campaign_events: {
        Row: {
          campaign_id: string
          created_at: string
          event_key: string | null
          event_type: string
          id: string
          metadata: NonNullable<Json>
          order_id: string | null
          product_id: string | null
          session_id: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          created_at?: string
          event_key?: string | null
          event_type: string
          id?: string
          metadata?: NonNullable<Json>
          order_id?: string | null
          product_id?: string | null
          session_id?: string | null
          user_id?: string | null
        }
        Update: {
          campaign_id?: string
          created_at?: string
          event_key?: string | null
          event_type?: string
          id?: string
          metadata?: NonNullable<Json>
          order_id?: string | null
          product_id?: string | null
          session_id?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "campaign_events_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "marketing_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_events_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_events_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_events_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "storefront_product_prices"
            referencedColumns: ["id"]
          },
        ]
      }
      categories: {
        Row: {
          created_at: string
          id: string
          image_url: string | null
          name: string
          slug: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          image_url?: string | null
          name: string
          slug: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          image_url?: string | null
          name?: string
          slug?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      category_subcategories: {
        Row: {
          category_id: string
          category_name: string
          created_at: string
          group_name: string
          id: string
          image_url: string | null
          name: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category_id: string
          category_name: string
          created_at?: string
          group_name: string
          id?: string
          image_url?: string | null
          name: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          category_id?: string
          category_name?: string
          created_at?: string
          group_name?: string
          id?: string
          image_url?: string | null
          name?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "subcategory_parent_fk"
            columns: ["category_id", "category_name"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id", "name"]
          },
        ]
      }
      chat_blocks: {
        Row: {
          blocked_id: string
          blocker_id: string
          created_at: string
          id: string
        }
        ComputedFields: never
        Insert: {
          blocked_id: string
          blocker_id: string
          created_at?: string
          id?: string
        }
        Update: {
          blocked_id?: string
          blocker_id?: string
          created_at?: string
          id?: string
        }
        Relationships: []
      }
      chat_reports: {
        Row: {
          conversation_id: string
          created_at: string
          details: string | null
          id: string
          message_id: string | null
          reason: string
          reported_user_id: string
          reporter_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          conversation_id: string
          created_at?: string
          details?: string | null
          id?: string
          message_id?: string | null
          reason: string
          reported_user_id: string
          reporter_id: string
          status?: string
        }
        Update: {
          conversation_id?: string
          created_at?: string
          details?: string | null
          id?: string
          message_id?: string | null
          reason?: string
          reported_user_id?: string
          reporter_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_reports_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_reports_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      checkout_group_finalization_authorizations: {
        Row: {
          created_at: string
          group_id: string
          order_id: string
          transaction_id: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          group_id: string
          order_id: string
          transaction_id: number
        }
        Update: {
          created_at?: string
          group_id?: string
          order_id?: string
          transaction_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "checkout_group_finalization_authorizations_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "checkout_group_payment_receipts"
            referencedColumns: ["group_id"]
          },
          {
            foreignKeyName: "checkout_group_finalization_authorizations_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "checkout_group_payment_allocations"
            referencedColumns: ["order_id"]
          },
        ]
      }
      checkout_group_financials: {
        Row: {
          created_at: string
          discount_total: number
          expected_order_count: number
          external_amount_due: number
          group_id: string
          order_total: number
          payment_method: string
          product_subtotal: number
          shipping_total: number
          store_credit_total: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          discount_total?: number
          expected_order_count: number
          external_amount_due: number
          group_id: string
          order_total: number
          payment_method: string
          product_subtotal: number
          shipping_total: number
          store_credit_total?: number
        }
        Update: {
          created_at?: string
          discount_total?: number
          expected_order_count?: number
          external_amount_due?: number
          group_id?: string
          order_total?: number
          payment_method?: string
          product_subtotal?: number
          shipping_total?: number
          store_credit_total?: number
        }
        Relationships: [
          {
            foreignKeyName: "checkout_group_financials_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: true
            referencedRelation: "checkout_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      checkout_group_order_reservations: {
        Row: {
          group_id: string
          order_id: string
          order_total: number
          seller_id: string
          transaction_id: number
          verified_phone: string
        }
        ComputedFields: never
        Insert: {
          group_id: string
          order_id: string
          order_total: number
          seller_id: string
          transaction_id: number
          verified_phone: string
        }
        Update: {
          group_id?: string
          order_id?: string
          order_total?: number
          seller_id?: string
          transaction_id?: number
          verified_phone?: string
        }
        Relationships: [
          {
            foreignKeyName: "checkout_group_order_reservations_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "checkout_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      checkout_group_orders: {
        Row: {
          created_at: string
          group_id: string
          order_id: string
          seller_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          group_id: string
          order_id: string
          seller_id: string
        }
        Update: {
          created_at?: string
          group_id?: string
          order_id?: string
          seller_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "checkout_group_orders_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "checkout_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "checkout_group_orders_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      checkout_group_payment_allocations: {
        Row: {
          allocated_amount: number
          created_at: string
          group_id: string
          internal_reference: string
          order_id: string
          seller_id: string
        }
        ComputedFields: never
        Insert: {
          allocated_amount: number
          created_at?: string
          group_id: string
          internal_reference: string
          order_id: string
          seller_id: string
        }
        Update: {
          allocated_amount?: number
          created_at?: string
          group_id?: string
          internal_reference?: string
          order_id?: string
          seller_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "checkout_group_payment_allocations_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "checkout_group_payment_requests"
            referencedColumns: ["group_id"]
          },
          {
            foreignKeyName: "checkout_group_payment_allocations_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "checkout_group_orders"
            referencedColumns: ["order_id"]
          },
        ]
      }
      checkout_group_payment_receipts: {
        Row: {
          currency: string
          group_id: string
          provider_transaction_id: string
          reference: string
          verified_amount: number
          verified_at: string
        }
        ComputedFields: never
        Insert: {
          currency?: string
          group_id: string
          provider_transaction_id: string
          reference: string
          verified_amount: number
          verified_at?: string
        }
        Update: {
          currency?: string
          group_id?: string
          provider_transaction_id?: string
          reference?: string
          verified_amount?: number
          verified_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "checkout_group_payment_receipts_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: true
            referencedRelation: "checkout_group_payment_requests"
            referencedColumns: ["group_id"]
          },
        ]
      }
      checkout_group_payment_requests: {
        Row: {
          amount: number
          channel: string
          created_at: string
          currency: string
          customer_id: string
          group_id: string
          provider: string
          reference: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          channel: string
          created_at?: string
          currency?: string
          customer_id: string
          group_id: string
          provider?: string
          reference: string
        }
        Update: {
          amount?: number
          channel?: string
          created_at?: string
          currency?: string
          customer_id?: string
          group_id?: string
          provider?: string
          reference?: string
        }
        Relationships: [
          {
            foreignKeyName: "checkout_group_payment_requests_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: true
            referencedRelation: "checkout_group_financials"
            referencedColumns: ["group_id"]
          },
        ]
      }
      checkout_group_payment_reviews: {
        Row: {
          created_at: string
          group_id: string
          id: string
          provider_reference: string
          provider_transaction_id: string | null
          reason: string
          reported_amount: number | null
          resolution_note: string | null
          resolved_at: string | null
          resolved_by: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          group_id: string
          id?: string
          provider_reference: string
          provider_transaction_id?: string | null
          reason: string
          reported_amount?: number | null
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
        }
        Update: {
          created_at?: string
          group_id?: string
          id?: string
          provider_reference?: string
          provider_transaction_id?: string | null
          reason?: string
          reported_amount?: number | null
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "checkout_group_payment_reviews_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "checkout_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      checkout_group_provider_sessions: {
        Row: {
          attempt_token: string
          created_at: string
          group_id: string
          network: string
          otp_attempts: number
          payer: string
          stage: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempt_token?: string
          created_at?: string
          group_id: string
          network: string
          otp_attempts?: number
          payer: string
          stage?: string
          updated_at?: string
        }
        Update: {
          attempt_token?: string
          created_at?: string
          group_id?: string
          network?: string
          otp_attempts?: number
          payer?: string
          stage?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "checkout_group_provider_sessions_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: true
            referencedRelation: "checkout_group_payment_requests"
            referencedColumns: ["group_id"]
          },
        ]
      }
      checkout_group_settings: {
        Row: {
          grouped_checkout_enabled: boolean
          grouped_cod_enabled: boolean
          grouped_prepaid_enabled: boolean
          id: boolean
          maximum_sellers: number
          mixed_delivery_enabled: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          grouped_checkout_enabled?: boolean
          grouped_cod_enabled?: boolean
          grouped_prepaid_enabled?: boolean
          id?: boolean
          maximum_sellers?: number
          mixed_delivery_enabled?: boolean
          updated_at?: string
        }
        Update: {
          grouped_checkout_enabled?: boolean
          grouped_cod_enabled?: boolean
          grouped_prepaid_enabled?: boolean
          id?: boolean
          maximum_sellers?: number
          mixed_delivery_enabled?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      checkout_groups: {
        Row: {
          created_at: string
          customer_id: string
          group_number: string
          id: string
          request_key: string
          request_payload: Json | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_id: string
          group_number?: string
          id?: string
          request_key: string
          request_payload?: Json | null
        }
        Update: {
          created_at?: string
          customer_id?: string
          group_number?: string
          id?: string
          request_key?: string
          request_payload?: Json | null
        }
        Relationships: []
      }
      cod_customer_tiers: {
        Row: {
          enabled: boolean
          maximum_active_orders: number
          maximum_order_total: number
          minimum_successful_orders: number
          tier: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          maximum_active_orders: number
          maximum_order_total: number
          minimum_successful_orders: number
          tier: string
          updated_at?: string
        }
        Update: {
          enabled?: boolean
          maximum_active_orders?: number
          maximum_order_total?: number
          minimum_successful_orders?: number
          tier?: string
          updated_at?: string
        }
        Relationships: []
      }
      cod_order_policy: {
        Row: {
          id: boolean
          minimum_order: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          minimum_order?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          id?: boolean
          minimum_order?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      conversations: {
        Row: {
          created_at: string
          customer_id: string
          id: string
          last_message_at: string
          order_id: string | null
          product_id: string | null
          seller_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_id: string
          id?: string
          last_message_at?: string
          order_id?: string | null
          product_id?: string | null
          seller_id: string
        }
        Update: {
          created_at?: string
          customer_id?: string
          id?: string
          last_message_at?: string
          order_id?: string | null
          product_id?: string | null
          seller_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversations_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "storefront_product_prices"
            referencedColumns: ["id"]
          },
        ]
      }
      coupons: {
        Row: {
          active: boolean
          code: string
          created_at: string
          discount_type: string
          expires_at: string | null
          id: string
          is_public: boolean
          max_uses: number | null
          min_spend: number
          seller_id: string | null
          used_count: number
          value: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code: string
          created_at?: string
          discount_type: string
          expires_at?: string | null
          id?: string
          is_public?: boolean
          max_uses?: number | null
          min_spend?: number
          seller_id?: string | null
          used_count?: number
          value: number
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
          discount_type?: string
          expires_at?: string | null
          id?: string
          is_public?: boolean
          max_uses?: number | null
          min_spend?: number
          seller_id?: string | null
          used_count?: number
          value?: number
        }
        Relationships: []
      }
      customer_wishlist_items: {
        Row: {
          created_at: string
          product_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          product_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          product_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_wishlist_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_wishlist_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "storefront_product_prices"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_zones: {
        Row: {
          eta: string
          fee: number
          id: string
          label: string
          regions: string[]
          sort: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          eta?: string
          fee?: number
          id: string
          label: string
          regions?: string[]
          sort?: number
          updated_at?: string
        }
        Update: {
          eta?: string
          fee?: number
          id?: string
          label?: string
          regions?: string[]
          sort?: number
          updated_at?: string
        }
        Relationships: []
      }
      dine_in_bill_pilot: {
        Row: {
          enabled: boolean
          seller_id: string
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          seller_id: string
        }
        Update: {
          enabled?: boolean
          seller_id?: string
        }
        Relationships: []
      }
      dine_in_checkins: {
        Row: {
          attempts: number
          guest_hash: string | null
          invite_expires: string
          invite_hash: string | null
          qr_token: string
          session_expires: string | null
          table_id: string
          visit_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          guest_hash?: string | null
          invite_expires: string
          invite_hash?: string | null
          qr_token: string
          session_expires?: string | null
          table_id: string
          visit_id?: string
        }
        Update: {
          attempts?: number
          guest_hash?: string | null
          invite_expires?: string
          invite_hash?: string | null
          qr_token?: string
          session_expires?: string | null
          table_id?: string
          visit_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "dine_in_checkins_table_id_fkey"
            columns: ["table_id"]
            isOneToOne: true
            referencedRelation: "dine_in_tables"
            referencedColumns: ["id"]
          },
        ]
      }
      dine_in_kitchen_events: {
        Row: {
          actor: string
          created_at: string
          id: string
          state: string
          ticket_id: string
        }
        ComputedFields: never
        Insert: {
          actor: string
          created_at?: string
          id?: string
          state: string
          ticket_id: string
        }
        Update: {
          actor?: string
          created_at?: string
          id?: string
          state?: string
          ticket_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "dine_in_kitchen_events_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "dine_in_kitchen_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      dine_in_kitchen_pilot: {
        Row: {
          enabled: boolean
          seller_id: string
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          seller_id: string
        }
        Update: {
          enabled?: boolean
          seller_id?: string
        }
        Relationships: []
      }
      dine_in_kitchen_tickets: {
        Row: {
          created_at: string
          dining_category: string
          id: string
          items: NonNullable<Json>
          request_id: string
          requested_items: NonNullable<Json>
          seller_id: string
          state: string
          table_id: string
          table_label: string
          total: number
          updated_at: string
          visit_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dining_category?: string
          id?: string
          items: NonNullable<Json>
          request_id: string
          requested_items: NonNullable<Json>
          seller_id: string
          state?: string
          table_id: string
          table_label: string
          total: number
          updated_at?: string
          visit_id: string
        }
        Update: {
          created_at?: string
          dining_category?: string
          id?: string
          items?: NonNullable<Json>
          request_id?: string
          requested_items?: NonNullable<Json>
          seller_id?: string
          state?: string
          table_id?: string
          table_label?: string
          total?: number
          updated_at?: string
          visit_id?: string
        }
        Relationships: []
      }
      dine_in_live_bills: {
        Row: {
          amount: number
          order_ids: string[]
          received_at: string | null
          received_by: string | null
          requested_at: string
          seller_id: string
          state: string
          table_id: string
          table_label: string
          visit_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          order_ids: string[]
          received_at?: string | null
          received_by?: string | null
          requested_at?: string
          seller_id: string
          state?: string
          table_id: string
          table_label: string
          visit_id: string
        }
        Update: {
          amount?: number
          order_ids?: string[]
          received_at?: string | null
          received_by?: string | null
          requested_at?: string
          seller_id?: string
          state?: string
          table_id?: string
          table_label?: string
          visit_id?: string
        }
        Relationships: []
      }
      dine_in_live_config: {
        Row: {
          cash_enabled: boolean
          momo_enabled: boolean
          momo_fee_fixed: number | null
          momo_fee_percent: number | null
          ordering_enabled: boolean
          seller_id: string
        }
        ComputedFields: never
        Insert: {
          cash_enabled?: boolean
          momo_enabled?: boolean
          momo_fee_fixed?: number | null
          momo_fee_percent?: number | null
          ordering_enabled?: boolean
          seller_id: string
        }
        Update: {
          cash_enabled?: boolean
          momo_enabled?: boolean
          momo_fee_fixed?: number | null
          momo_fee_percent?: number | null
          ordering_enabled?: boolean
          seller_id?: string
        }
        Relationships: []
      }
      dine_in_live_events: {
        Row: {
          actor: string | null
          created_at: string
          id: string
          order_id: string
          state: string
        }
        ComputedFields: never
        Insert: {
          actor?: string | null
          created_at?: string
          id?: string
          order_id: string
          state: string
        }
        Update: {
          actor?: string | null
          created_at?: string
          id?: string
          order_id?: string
          state?: string
        }
        Relationships: [
          {
            foreignKeyName: "dine_in_live_events_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "dine_in_live_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      dine_in_live_orders: {
        Row: {
          created_at: string
          dining_category: string
          id: string
          items: NonNullable<Json>
          request_id: string
          requested_items: NonNullable<Json>
          seller_id: string
          state: string
          table_id: string
          table_label: string
          total: number
          visit_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dining_category: string
          id?: string
          items: NonNullable<Json>
          request_id: string
          requested_items: NonNullable<Json>
          seller_id: string
          state?: string
          table_id: string
          table_label: string
          total: number
          visit_id: string
        }
        Update: {
          created_at?: string
          dining_category?: string
          id?: string
          items?: NonNullable<Json>
          request_id?: string
          requested_items?: NonNullable<Json>
          seller_id?: string
          state?: string
          table_id?: string
          table_label?: string
          total?: number
          visit_id?: string
        }
        Relationships: []
      }
      dine_in_live_reservations: {
        Row: {
          order_id: string
          product_id: string
          quantity: number
        }
        ComputedFields: never
        Insert: {
          order_id: string
          product_id: string
          quantity: number
        }
        Update: {
          order_id?: string
          product_id?: string
          quantity?: number
        }
        Relationships: [
          {
            foreignKeyName: "dine_in_live_reservations_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "dine_in_live_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dine_in_live_reservations_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dine_in_live_reservations_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "storefront_product_prices"
            referencedColumns: ["id"]
          },
        ]
      }
      dine_in_momo_events: {
        Row: {
          created_at: string
          event: string
          id: string
          reference: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event: string
          id?: string
          reference: string
        }
        Update: {
          created_at?: string
          event?: string
          id?: string
          reference?: string
        }
        Relationships: [
          {
            foreignKeyName: "dine_in_momo_events_reference_fkey"
            columns: ["reference"]
            isOneToOne: false
            referencedRelation: "dine_in_momo_intents"
            referencedColumns: ["reference"]
          },
        ]
      }
      dine_in_momo_intents: {
        Row: {
          bill_amount: number
          claimed_at: string | null
          collection_amount: number
          created_at: string
          customer_fee: number
          provider_transaction_id: string | null
          reference: string
          resolved_at: string | null
          seller_id: string
          state: string
          visit_id: string
        }
        ComputedFields: never
        Insert: {
          bill_amount: number
          claimed_at?: string | null
          collection_amount: number
          created_at?: string
          customer_fee?: number
          provider_transaction_id?: string | null
          reference: string
          resolved_at?: string | null
          seller_id: string
          state?: string
          visit_id: string
        }
        Update: {
          bill_amount?: number
          claimed_at?: string | null
          collection_amount?: number
          created_at?: string
          customer_fee?: number
          provider_transaction_id?: string | null
          reference?: string
          resolved_at?: string | null
          seller_id?: string
          state?: string
          visit_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "dine_in_momo_intents_visit_id_fkey"
            columns: ["visit_id"]
            isOneToOne: true
            referencedRelation: "dine_in_live_bills"
            referencedColumns: ["visit_id"]
          },
        ]
      }
      dine_in_price_categories: {
        Row: {
          adjustment_percent: number
          id: string
          name: string
          seller_id: string
        }
        ComputedFields: never
        Insert: {
          adjustment_percent?: number
          id?: string
          name: string
          seller_id: string
        }
        Update: {
          adjustment_percent?: number
          id?: string
          name?: string
          seller_id?: string
        }
        Relationships: []
      }
      dine_in_price_overrides: {
        Row: {
          base_price: number
          category_id: string
          product_id: string
          seller_id: string
        }
        ComputedFields: never
        Insert: {
          base_price: number
          category_id: string
          product_id: string
          seller_id: string
        }
        Update: {
          base_price?: number
          category_id?: string
          product_id?: string
          seller_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "dine_in_price_overrides_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dine_in_price_overrides_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "storefront_product_prices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dine_in_price_overrides_seller_id_category_id_fkey"
            columns: ["seller_id", "category_id"]
            isOneToOne: false
            referencedRelation: "dine_in_price_categories"
            referencedColumns: ["seller_id", "id"]
          },
        ]
      }
      dine_in_settings: {
        Row: {
          indoor_enabled: boolean
          outdoor_enabled: boolean
          seller_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          indoor_enabled?: boolean
          outdoor_enabled?: boolean
          seller_id: string
          updated_at?: string
        }
        Update: {
          indoor_enabled?: boolean
          outdoor_enabled?: boolean
          seller_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      dine_in_tables: {
        Row: {
          active: boolean
          area: string
          created_at: string
          id: string
          label: string
          price_category_id: string | null
          qr_token: string
          section: string
          seller_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          area: string
          created_at?: string
          id?: string
          label: string
          price_category_id?: string | null
          qr_token?: string
          section?: string
          seller_id: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          area?: string
          created_at?: string
          id?: string
          label?: string
          price_category_id?: string | null
          qr_token?: string
          section?: string
          seller_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "dine_in_table_price_category_fkey"
            columns: ["seller_id", "price_category_id"]
            isOneToOne: false
            referencedRelation: "dine_in_price_categories"
            referencedColumns: ["seller_id", "id"]
          },
          {
            foreignKeyName: "dine_in_tables_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "dine_in_settings"
            referencedColumns: ["seller_id"]
          },
        ]
      }
      dine_in_test_bills: {
        Row: {
          amount: number
          closed_at: string | null
          closed_by: string | null
          requested_at: string
          seller_id: string
          state: string
          table_id: string
          table_label: string
          ticket_ids: string[]
          visit_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          closed_at?: string | null
          closed_by?: string | null
          requested_at?: string
          seller_id: string
          state?: string
          table_id: string
          table_label: string
          ticket_ids: string[]
          visit_id: string
        }
        Update: {
          amount?: number
          closed_at?: string | null
          closed_by?: string | null
          requested_at?: string
          seller_id?: string
          state?: string
          table_id?: string
          table_label?: string
          ticket_ids?: string[]
          visit_id?: string
        }
        Relationships: []
      }
      door_cod_checkout_plans: {
        Row: {
          amount_due: number
          created_at: string
          customer_id: string
          delivery_fee: number
          delivery_snapshot: NonNullable<Json>
          discount: number
          id: string
          order_id: string
          order_total: number
          priced_items: NonNullable<Json>
          product_subtotal: number
          seller_id: string
          store_credit: number
          verified_phone: string
        }
        ComputedFields: never
        Insert: {
          amount_due: number
          created_at?: string
          customer_id: string
          delivery_fee: number
          delivery_snapshot: NonNullable<Json>
          discount?: number
          id?: string
          order_id: string
          order_total: number
          priced_items: NonNullable<Json>
          product_subtotal: number
          seller_id: string
          store_credit?: number
          verified_phone: string
        }
        Update: {
          amount_due?: number
          created_at?: string
          customer_id?: string
          delivery_fee?: number
          delivery_snapshot?: NonNullable<Json>
          discount?: number
          id?: string
          order_id?: string
          order_total?: number
          priced_items?: NonNullable<Json>
          product_subtotal?: number
          seller_id?: string
          store_credit?: number
          verified_phone?: string
        }
        Relationships: [
          {
            foreignKeyName: "door_cod_checkout_plans_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      door_cod_collection_proofs: {
        Row: {
          amount_collected: number
          challenge_id: string
          collected_at: string
          collected_by: string
          customer_id: string
          order_id: string
          payment_channel: string
          provider_reference: string | null
          seller_id: string
        }
        ComputedFields: never
        Insert: {
          amount_collected: number
          challenge_id: string
          collected_at?: string
          collected_by: string
          customer_id: string
          order_id: string
          payment_channel: string
          provider_reference?: string | null
          seller_id: string
        }
        Update: {
          amount_collected?: number
          challenge_id?: string
          collected_at?: string
          collected_by?: string
          customer_id?: string
          order_id?: string
          payment_channel?: string
          provider_reference?: string | null
          seller_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "door_cod_collection_proofs_challenge_id_fkey"
            columns: ["challenge_id"]
            isOneToOne: true
            referencedRelation: "door_cod_delivery_challenges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "door_cod_collection_proofs_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "door_cod_checkout_plans"
            referencedColumns: ["order_id"]
          },
        ]
      }
      door_cod_delivery_challenges: {
        Row: {
          attempts: number
          code_hash: string
          consumed_at: string | null
          customer_id: string
          expires_at: string
          id: string
          issued_at: string
          order_id: string
          revoked_at: string | null
          salt: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          code_hash: string
          consumed_at?: string | null
          customer_id: string
          expires_at: string
          id?: string
          issued_at?: string
          order_id: string
          revoked_at?: string | null
          salt?: string
        }
        Update: {
          attempts?: number
          code_hash?: string
          consumed_at?: string | null
          customer_id?: string
          expires_at?: string
          id?: string
          issued_at?: string
          order_id?: string
          revoked_at?: string | null
          salt?: string
        }
        Relationships: [
          {
            foreignKeyName: "door_cod_delivery_challenges_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "door_cod_checkout_plans"
            referencedColumns: ["order_id"]
          },
        ]
      }
      door_cod_settings: {
        Row: {
          collection_enabled: boolean
          id: boolean
          otp_required: boolean
          preparation_enabled: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          collection_enabled?: boolean
          id?: boolean
          otp_required?: boolean
          preparation_enabled?: boolean
          updated_at?: string
        }
        Update: {
          collection_enabled?: boolean
          id?: boolean
          otp_required?: boolean
          preparation_enabled?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      door_cod_verified_payments: {
        Row: {
          amount: number
          order_id: string
          provider: string
          provider_reference: string
          verified_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          order_id: string
          provider: string
          provider_reference: string
          verified_at?: string
        }
        Update: {
          amount?: number
          order_id?: string
          provider?: string
          provider_reference?: string
          verified_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "door_cod_verified_payments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "door_cod_checkout_plans"
            referencedColumns: ["order_id"]
          },
        ]
      }
      flash_sale_items: {
        Row: {
          flash_sale_id: string
          id: string
          product_id: string
          sale_price: number
        }
        ComputedFields: never
        Insert: {
          flash_sale_id: string
          id?: string
          product_id: string
          sale_price: number
        }
        Update: {
          flash_sale_id?: string
          id?: string
          product_id?: string
          sale_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "flash_sale_items_flash_sale_id_fkey"
            columns: ["flash_sale_id"]
            isOneToOne: false
            referencedRelation: "flash_sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "flash_sale_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "flash_sale_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "storefront_product_prices"
            referencedColumns: ["id"]
          },
        ]
      }
      flash_sales: {
        Row: {
          active: boolean
          created_at: string
          ends_at: string
          id: string
          starts_at: string
          title: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          ends_at: string
          id?: string
          starts_at?: string
          title: string
        }
        Update: {
          active?: boolean
          created_at?: string
          ends_at?: string
          id?: string
          starts_at?: string
          title?: string
        }
        Relationships: []
      }
      food_option_choices: {
        Row: {
          created_at: string
          group_id: string
          id: string
          is_active: boolean
          name: string
          price_adjustment: number
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          group_id: string
          id?: string
          is_active?: boolean
          name: string
          price_adjustment?: number
          sort_order?: number
        }
        Update: {
          created_at?: string
          group_id?: string
          id?: string
          is_active?: boolean
          name?: string
          price_adjustment?: number
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "food_option_choices_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "food_option_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      food_option_groups: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          max_choices: number
          min_choices: number
          name: string
          product_id: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          max_choices?: number
          min_choices?: number
          name: string
          product_id: string
          sort_order?: number
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          max_choices?: number
          min_choices?: number
          name?: string
          product_id?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "food_option_groups_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "food_option_groups_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "storefront_product_prices"
            referencedColumns: ["id"]
          },
        ]
      }
      food_order_details: {
        Row: {
          accepted_at: string | null
          completed_at: string | null
          created_at: string
          delivery_fee: number
          dispatched_at: string | null
          fulfillment_method: string
          order_id: string
          preparation_minutes: number
          preparing_at: string | null
          ready_at: string | null
          requested_for: string | null
          seller_id: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          completed_at?: string | null
          created_at?: string
          delivery_fee?: number
          dispatched_at?: string | null
          fulfillment_method: string
          order_id: string
          preparation_minutes?: number
          preparing_at?: string | null
          ready_at?: string | null
          requested_for?: string | null
          seller_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          accepted_at?: string | null
          completed_at?: string | null
          created_at?: string
          delivery_fee?: number
          dispatched_at?: string | null
          fulfillment_method?: string
          order_id?: string
          preparation_minutes?: number
          preparing_at?: string | null
          ready_at?: string | null
          requested_for?: string | null
          seller_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "food_order_details_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      food_seller_settings: {
        Row: {
          accepting_orders: boolean
          closes_at: string
          created_at: string
          days_open: string[]
          default_preparation_minutes: number
          is_food_seller: boolean
          opens_at: string
          scheduled_orders_enabled: boolean
          seller_id: string
          timezone: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          accepting_orders?: boolean
          closes_at?: string
          created_at?: string
          days_open?: string[]
          default_preparation_minutes?: number
          is_food_seller?: boolean
          opens_at?: string
          scheduled_orders_enabled?: boolean
          seller_id: string
          timezone?: string
          updated_at?: string
        }
        Update: {
          accepting_orders?: boolean
          closes_at?: string
          created_at?: string
          days_open?: string[]
          default_preparation_minutes?: number
          is_food_seller?: boolean
          opens_at?: string
          scheduled_orders_enabled?: boolean
          seller_id?: string
          timezone?: string
          updated_at?: string
        }
        Relationships: []
      }
      inbox_messages: {
        Row: {
          body: string
          created_at: string
          id: string
          product_image: string | null
          product_name: string | null
          read: boolean
          title: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          id?: string
          product_image?: string | null
          product_name?: string | null
          read?: boolean
          title: string
          user_id?: string | null
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          product_image?: string | null
          product_name?: string | null
          read?: boolean
          title?: string
          user_id?: string | null
        }
        Relationships: []
      }
      marketing_campaigns: {
        Row: {
          budget: number | null
          campaign_type: string
          created_at: string
          created_by: string | null
          description: string | null
          ends_at: string | null
          id: string
          name: string
          source_id: string | null
          source_type: string | null
          starts_at: string | null
          status: string
          target_config: NonNullable<Json>
          target_type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          budget?: number | null
          campaign_type: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          ends_at?: string | null
          id?: string
          name: string
          source_id?: string | null
          source_type?: string | null
          starts_at?: string | null
          status?: string
          target_config?: NonNullable<Json>
          target_type?: string
          updated_at?: string
        }
        Update: {
          budget?: number | null
          campaign_type?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          ends_at?: string | null
          id?: string
          name?: string
          source_id?: string | null
          source_type?: string | null
          starts_at?: string | null
          status?: string
          target_config?: NonNullable<Json>
          target_type?: string
          updated_at?: string
        }
        Relationships: []
      }
      marketing_wallet_transactions: {
        Row: {
          amount: number
          created_at: string
          currency: string
          description: string
          id: string
          idempotency_key: string
          order_id: string | null
          referral_event_id: string | null
          status: string
          transaction_type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          currency?: string
          description: string
          id?: string
          idempotency_key: string
          order_id?: string | null
          referral_event_id?: string | null
          status?: string
          transaction_type: string
          user_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          currency?: string
          description?: string
          id?: string
          idempotency_key?: string
          order_id?: string | null
          referral_event_id?: string | null
          status?: string
          transaction_type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "marketing_wallet_transactions_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "marketing_wallet_transactions_referral_event_id_fkey"
            columns: ["referral_event_id"]
            isOneToOne: false
            referencedRelation: "referral_events"
            referencedColumns: ["id"]
          },
        ]
      }
      marketing_wallets: {
        Row: {
          currency: string
          promotional_balance: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          currency?: string
          promotional_balance?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          currency?: string
          promotional_balance?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      messages: {
        Row: {
          body: string
          conversation_id: string
          created_at: string
          delivered: boolean
          id: string
          read: boolean
          reply_to_id: string | null
          sender_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          conversation_id: string
          created_at?: string
          delivered?: boolean
          id?: string
          read?: boolean
          reply_to_id?: string | null
          sender_id: string
        }
        Update: {
          body?: string
          conversation_id?: string
          created_at?: string
          delivered?: boolean
          id?: string
          read?: boolean
          reply_to_id?: string | null
          sender_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_reply_to_id_fkey"
            columns: ["reply_to_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      mobile_auth_rate_buckets: {
        Row: {
          bucket: string
          hits: number
          window_start: string
        }
        ComputedFields: never
        Insert: {
          bucket: string
          hits: number
          window_start: string
        }
        Update: {
          bucket?: string
          hits?: number
          window_start?: string
        }
        Relationships: []
      }
      mobile_collection_config: {
        Row: {
          enabled: boolean
          id: number
          pilot_expires_at: string | null
          pilot_max_total: number
          pilot_started_at: string | null
          pilot_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          id: number
          pilot_expires_at?: string | null
          pilot_max_total?: number
          pilot_started_at?: string | null
          pilot_user_id?: string | null
        }
        Update: {
          enabled?: boolean
          id?: number
          pilot_expires_at?: string | null
          pilot_max_total?: number
          pilot_started_at?: string | null
          pilot_user_id?: string | null
        }
        Relationships: []
      }
      mobile_collection_receipts: {
        Row: {
          acknowledged_at: string | null
          amount: number
          created_at: string
          order_id: string
          order_number: string
          request_key: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string | null
          amount: number
          created_at?: string
          order_id: string
          order_number: string
          request_key: string
          user_id: string
        }
        Update: {
          acknowledged_at?: string | null
          amount?: number
          created_at?: string
          order_id?: string
          order_number?: string
          request_key?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mobile_collection_receipts_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      mobile_payment_attempts: {
        Row: {
          acknowledged_at: string | null
          amount: number
          channel: string
          created_at: string
          id: string
          otp_attempts: number
          payer: string
          request_key: string
          state: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string | null
          amount: number
          channel: string
          created_at?: string
          id?: string
          otp_attempts?: number
          payer: string
          request_key: string
          state?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          acknowledged_at?: string | null
          amount?: number
          channel?: string
          created_at?: string
          id?: string
          otp_attempts?: number
          payer?: string
          request_key?: string
          state?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      mobile_payment_config: {
        Row: {
          enabled: boolean
          id: number
          pilot_expires_at: string | null
          pilot_max_total: number
          pilot_started_at: string | null
          pilot_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          id: number
          pilot_expires_at?: string | null
          pilot_max_total?: number
          pilot_started_at?: string | null
          pilot_user_id?: string | null
        }
        Update: {
          enabled?: boolean
          id?: number
          pilot_expires_at?: string | null
          pilot_max_total?: number
          pilot_started_at?: string | null
          pilot_user_id?: string | null
        }
        Relationships: []
      }
      mobile_phone_challenges: {
        Row: {
          attempts: number
          challenge_id: string
          code_hash: string
          expires_at: string
          phone: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          challenge_id: string
          code_hash: string
          expires_at: string
          phone: string
          user_id: string
        }
        Update: {
          attempts?: number
          challenge_id?: string
          code_hash?: string
          expires_at?: string
          phone?: string
          user_id?: string
        }
        Relationships: []
      }
      mobile_recovery_challenges: {
        Row: {
          attempts: number
          challenge_id: string
          code_hash: string
          consumed_at: string | null
          expires_at: string
          owner_verified_at: string
          phone: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          challenge_id: string
          code_hash: string
          consumed_at?: string | null
          expires_at: string
          owner_verified_at: string
          phone: string
          user_id: string
        }
        Update: {
          attempts?: number
          challenge_id?: string
          code_hash?: string
          consumed_at?: string | null
          expires_at?: string
          owner_verified_at?: string
          phone?: string
          user_id?: string
        }
        Relationships: []
      }
      moolre_payout_attempts: {
        Row: {
          amount: number
          channel: string
          completed_at: string | null
          created_at: string
          currency: string
          expected_name: string
          externalref: string
          id: string
          moolre_code: string | null
          moolre_message: string | null
          moolre_transaction_id: string | null
          receiver: string
          seller_id: string
          status: string
          txstatus: number | null
          updated_at: string
          validated_name: string | null
          withdrawal_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          channel: string
          completed_at?: string | null
          created_at?: string
          currency?: string
          expected_name: string
          externalref: string
          id?: string
          moolre_code?: string | null
          moolre_message?: string | null
          moolre_transaction_id?: string | null
          receiver: string
          seller_id: string
          status?: string
          txstatus?: number | null
          updated_at?: string
          validated_name?: string | null
          withdrawal_id: string
        }
        Update: {
          amount?: number
          channel?: string
          completed_at?: string | null
          created_at?: string
          currency?: string
          expected_name?: string
          externalref?: string
          id?: string
          moolre_code?: string | null
          moolre_message?: string | null
          moolre_transaction_id?: string | null
          receiver?: string
          seller_id?: string
          status?: string
          txstatus?: number | null
          updated_at?: string
          validated_name?: string | null
          withdrawal_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "moolre_payout_attempts_withdrawal_id_fkey"
            columns: ["withdrawal_id"]
            isOneToOne: false
            referencedRelation: "withdrawal_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          body: string | null
          created_at: string
          id: string
          link: string | null
          pushed: boolean
          read: boolean
          title: string
          type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          created_at?: string
          id?: string
          link?: string | null
          pushed?: boolean
          read?: boolean
          title: string
          type: string
          user_id: string
        }
        Update: {
          body?: string | null
          created_at?: string
          id?: string
          link?: string | null
          pushed?: boolean
          read?: boolean
          title?: string
          type?: string
          user_id?: string
        }
        Relationships: []
      }
      order_issues: {
        Row: {
          admin_note: string | null
          created_at: string
          description: string
          id: string
          kind: string
          order_id: string
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          admin_note?: string | null
          created_at?: string
          description: string
          id?: string
          kind: string
          order_id: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          admin_note?: string | null
          created_at?: string
          description?: string
          id?: string
          kind?: string
          order_id?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_issues_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_items: {
        Row: {
          escrow_release_at: string | null
          escrow_released: boolean
          fulfillment_status: string
          id: string
          image_url: string | null
          name: string
          old_price: number | null
          order_id: string
          price: number
          product_id: string | null
          qty: number
          rider_name: string | null
          rider_phone: string | null
          seller_id: string | null
          seller_net: number | null
          tracking_note: string | null
        }
        ComputedFields: never
        Insert: {
          escrow_release_at?: string | null
          escrow_released?: boolean
          fulfillment_status?: string
          id?: string
          image_url?: string | null
          name: string
          old_price?: number | null
          order_id: string
          price: number
          product_id?: string | null
          qty: number
          rider_name?: string | null
          rider_phone?: string | null
          seller_id?: string | null
          seller_net?: number | null
          tracking_note?: string | null
        }
        Update: {
          escrow_release_at?: string | null
          escrow_released?: boolean
          fulfillment_status?: string
          id?: string
          image_url?: string | null
          name?: string
          old_price?: number | null
          order_id?: string
          price?: number
          product_id?: string | null
          qty?: number
          rider_name?: string | null
          rider_phone?: string | null
          seller_id?: string | null
          seller_net?: number | null
          tracking_note?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "storefront_product_prices"
            referencedColumns: ["id"]
          },
        ]
      }
      order_status_history: {
        Row: {
          created_at: string
          id: string
          order_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          order_id: string
          status: string
        }
        Update: {
          created_at?: string
          id?: string
          order_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_status_history_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          amount_paid: number | null
          cancelled_at: string | null
          cancelled_by: string | null
          coupon_code: string | null
          created_at: string
          delivery_address: string | null
          delivery_city: string | null
          delivery_name: string | null
          delivery_notes: string | null
          delivery_phone: string | null
          delivery_region: string | null
          delivery_type: string
          delivery_zone: string | null
          destination_latitude: number | null
          destination_longitude: number | null
          discount: number
          estimated_delivery_date: string | null
          id: string
          item_count: number
          order_number: string
          payment_method: string
          payment_reference: string | null
          payment_status: string
          paystack_access_code: string | null
          pickup_station: string | null
          refund_note: string | null
          refund_status: string
          refunded_at: string | null
          shipping_fee: number
          status: string
          store_credit_applied: number
          total: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_paid?: number | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          coupon_code?: string | null
          created_at?: string
          delivery_address?: string | null
          delivery_city?: string | null
          delivery_name?: string | null
          delivery_notes?: string | null
          delivery_phone?: string | null
          delivery_region?: string | null
          delivery_type?: string
          delivery_zone?: string | null
          destination_latitude?: number | null
          destination_longitude?: number | null
          discount?: number
          estimated_delivery_date?: string | null
          id?: string
          item_count: number
          order_number?: string
          payment_method?: string
          payment_reference?: string | null
          payment_status?: string
          paystack_access_code?: string | null
          pickup_station?: string | null
          refund_note?: string | null
          refund_status?: string
          refunded_at?: string | null
          shipping_fee?: number
          status?: string
          store_credit_applied?: number
          total: number
          user_id: string
        }
        Update: {
          amount_paid?: number | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          coupon_code?: string | null
          created_at?: string
          delivery_address?: string | null
          delivery_city?: string | null
          delivery_name?: string | null
          delivery_notes?: string | null
          delivery_phone?: string | null
          delivery_region?: string | null
          delivery_type?: string
          delivery_zone?: string | null
          destination_latitude?: number | null
          destination_longitude?: number | null
          discount?: number
          estimated_delivery_date?: string | null
          id?: string
          item_count?: number
          order_number?: string
          payment_method?: string
          payment_reference?: string | null
          payment_status?: string
          paystack_access_code?: string | null
          pickup_station?: string | null
          refund_note?: string | null
          refund_status?: string
          refunded_at?: string | null
          shipping_fee?: number
          status?: string
          store_credit_applied?: number
          total?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "orders_user_id_profiles_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ordinary_payment_review_events: {
        Row: {
          actor_id: string
          amount: number
          created_at: string
          database_actor: string
          evidence_id: string | null
          evidence_reference: string | null
          id: string
          kind: string
          note: string
          order_id: string
          reference: string
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          amount: number
          created_at?: string
          database_actor?: string
          evidence_id?: string | null
          evidence_reference?: string | null
          id?: string
          kind: string
          note: string
          order_id: string
          reference: string
        }
        Update: {
          actor_id?: string
          amount?: number
          created_at?: string
          database_actor?: string
          evidence_id?: string | null
          evidence_reference?: string | null
          id?: string
          kind?: string
          note?: string
          order_id?: string
          reference?: string
        }
        Relationships: [
          {
            foreignKeyName: "ordinary_payment_review_events_evidence_id_fkey"
            columns: ["evidence_id"]
            isOneToOne: false
            referencedRelation: "ordinary_payment_review_events"
            referencedColumns: ["id"]
          },
        ]
      }
      payout_accounts: {
        Row: {
          account_name: string
          account_number: string
          created_at: string
          id: string
          is_default: boolean
          method: string
          provider: string | null
          seller_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_name: string
          account_number: string
          created_at?: string
          id?: string
          is_default?: boolean
          method: string
          provider?: string | null
          seller_id: string
          updated_at?: string
        }
        Update: {
          account_name?: string
          account_number?: string
          created_at?: string
          id?: string
          is_default?: boolean
          method?: string
          provider?: string | null
          seller_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      phone_signup_challenges: {
        Row: {
          attempts: number
          challenge_id: string
          code_hash: string
          consumed_at: string | null
          expires_at: string
          phone: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          challenge_id: string
          code_hash: string
          consumed_at?: string | null
          expires_at: string
          phone: string
        }
        Update: {
          attempts?: number
          challenge_id?: string
          code_hash?: string
          consumed_at?: string | null
          expires_at?: string
          phone?: string
        }
        Relationships: []
      }
      phone_verifications: {
        Row: {
          attempts: number
          code_hash: string
          created_at: string
          expires_at: string
          id: string
          phone: string
          user_id: string
          verified_at: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          code_hash: string
          created_at?: string
          expires_at: string
          id?: string
          phone: string
          user_id: string
          verified_at?: string | null
        }
        Update: {
          attempts?: number
          code_hash?: string
          created_at?: string
          expires_at?: string
          id?: string
          phone?: string
          user_id?: string
          verified_at?: string | null
        }
        Relationships: []
      }
      pickup_cod_checkout_plans: {
        Row: {
          accepted_offer_id: string
          cancelled_at: string | null
          cod_fee: number
          created_at: string
          customer_id: string
          due_at_station: number
          expires_at: string
          handling_fee: number
          id: string
          mode: string
          partnership_id: string
          priced_items: NonNullable<Json>
          product_subtotal: number
          quote_id: string
          seller_id: string
          station_id: string
          total: number
          transport_fee: number
          trusted_customer: boolean
          upfront: number
          verified_phone: string
        }
        ComputedFields: never
        Insert: {
          accepted_offer_id: string
          cancelled_at?: string | null
          cod_fee: number
          created_at?: string
          customer_id: string
          due_at_station: number
          expires_at: string
          handling_fee: number
          id?: string
          mode: string
          partnership_id: string
          priced_items: NonNullable<Json>
          product_subtotal: number
          quote_id: string
          seller_id: string
          station_id: string
          total: number
          transport_fee: number
          trusted_customer: boolean
          upfront: number
          verified_phone: string
        }
        Update: {
          accepted_offer_id?: string
          cancelled_at?: string | null
          cod_fee?: number
          created_at?: string
          customer_id?: string
          due_at_station?: number
          expires_at?: string
          handling_fee?: number
          id?: string
          mode?: string
          partnership_id?: string
          priced_items?: NonNullable<Json>
          product_subtotal?: number
          quote_id?: string
          seller_id?: string
          station_id?: string
          total?: number
          transport_fee?: number
          trusted_customer?: boolean
          upfront?: number
          verified_phone?: string
        }
        Relationships: [
          {
            foreignKeyName: "pickup_cod_checkout_plans_accepted_offer_id_fkey"
            columns: ["accepted_offer_id"]
            isOneToOne: false
            referencedRelation: "pickup_partnership_offer_decisions"
            referencedColumns: ["offer_id"]
          },
          {
            foreignKeyName: "pickup_cod_checkout_plans_partnership_id_fkey"
            columns: ["partnership_id"]
            isOneToOne: false
            referencedRelation: "seller_pickup_partnerships"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pickup_cod_checkout_plans_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: true
            referencedRelation: "pickup_transport_quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pickup_cod_checkout_plans_station_id_fkey"
            columns: ["station_id"]
            isOneToOne: false
            referencedRelation: "pickup_stations"
            referencedColumns: ["id"]
          },
        ]
      }
      pickup_cod_policies: {
        Row: {
          accepted_offer_id: string
          maximum_total: number
          mode: string
          partnership_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          accepted_offer_id: string
          maximum_total: number
          mode: string
          partnership_id: string
          updated_at?: string
        }
        Update: {
          accepted_offer_id?: string
          maximum_total?: number
          mode?: string
          partnership_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pickup_cod_policies_accepted_offer_id_fkey"
            columns: ["accepted_offer_id"]
            isOneToOne: false
            referencedRelation: "pickup_partnership_offer_decisions"
            referencedColumns: ["offer_id"]
          },
          {
            foreignKeyName: "pickup_cod_policies_partnership_id_fkey"
            columns: ["partnership_id"]
            isOneToOne: true
            referencedRelation: "seller_pickup_partnerships"
            referencedColumns: ["id"]
          },
        ]
      }
      pickup_collection_challenges: {
        Row: {
          attempts: number
          code_hash: string
          consumed_at: string | null
          customer_id: string
          expires_at: string
          id: string
          issued_at: string
          parcel_id: string
          revoked_at: string | null
          salt: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          code_hash: string
          consumed_at?: string | null
          customer_id: string
          expires_at: string
          id?: string
          issued_at?: string
          parcel_id: string
          revoked_at?: string | null
          salt?: string
        }
        Update: {
          attempts?: number
          code_hash?: string
          consumed_at?: string | null
          customer_id?: string
          expires_at?: string
          id?: string
          issued_at?: string
          parcel_id?: string
          revoked_at?: string | null
          salt?: string
        }
        Relationships: [
          {
            foreignKeyName: "pickup_collection_challenges_parcel_id_fkey"
            columns: ["parcel_id"]
            isOneToOne: false
            referencedRelation: "pickup_parcels"
            referencedColumns: ["id"]
          },
        ]
      }
      pickup_collection_proofs: {
        Row: {
          challenge_id: string
          collected_at: string
          collected_by: string
          customer_id: string
          parcel_id: string
        }
        ComputedFields: never
        Insert: {
          challenge_id: string
          collected_at?: string
          collected_by: string
          customer_id: string
          parcel_id: string
        }
        Update: {
          challenge_id?: string
          collected_at?: string
          collected_by?: string
          customer_id?: string
          parcel_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pickup_collection_proofs_challenge_id_fkey"
            columns: ["challenge_id"]
            isOneToOne: true
            referencedRelation: "pickup_collection_challenges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pickup_collection_proofs_parcel_id_fkey"
            columns: ["parcel_id"]
            isOneToOne: true
            referencedRelation: "pickup_parcels"
            referencedColumns: ["id"]
          },
        ]
      }
      pickup_conversations: {
        Row: {
          closed: boolean
          created_at: string
          id: string
          last_message_at: string
          seller_id: string
          seller_shop_name: string
          station_code: string
          station_id: string
          station_name: string
        }
        ComputedFields: never
        Insert: {
          closed?: boolean
          created_at?: string
          id?: string
          last_message_at?: string
          seller_id: string
          seller_shop_name: string
          station_code: string
          station_id: string
          station_name: string
        }
        Update: {
          closed?: boolean
          created_at?: string
          id?: string
          last_message_at?: string
          seller_id?: string
          seller_shop_name?: string
          station_code?: string
          station_id?: string
          station_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "pickup_conversations_station_id_fkey"
            columns: ["station_id"]
            isOneToOne: false
            referencedRelation: "pickup_stations"
            referencedColumns: ["id"]
          },
        ]
      }
      pickup_discovery_policy: {
        Row: {
          id: boolean
          radius_km: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          radius_km?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          id?: boolean
          radius_km?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      pickup_instant_bundles: {
        Row: {
          id: string
          items: NonNullable<Json>
          parcel_size: string
          seller_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          items: NonNullable<Json>
          parcel_size: string
          seller_id: string
          updated_at?: string
        }
        Update: {
          id?: string
          items?: NonNullable<Json>
          parcel_size?: string
          seller_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      pickup_instant_cancel_authorizations: {
        Row: {
          group_id: string
          transaction_id: number
        }
        ComputedFields: never
        Insert: {
          group_id: string
          transaction_id: number
        }
        Update: {
          group_id?: string
          transaction_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "pickup_instant_cancel_authorizations_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: true
            referencedRelation: "checkout_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      pickup_instant_cancel_requests: {
        Row: {
          customer_id: string
          group_id: string
          requested_at: string
        }
        ComputedFields: never
        Insert: {
          customer_id: string
          group_id: string
          requested_at?: string
        }
        Update: {
          customer_id?: string
          group_id?: string
          requested_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pickup_instant_cancel_requests_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: true
            referencedRelation: "checkout_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      pickup_instant_group_quote_links: {
        Row: {
          group_id: string
          instant_quote_id: string
          transport_quote_id: string
        }
        ComputedFields: never
        Insert: {
          group_id: string
          instant_quote_id: string
          transport_quote_id: string
        }
        Update: {
          group_id?: string
          instant_quote_id?: string
          transport_quote_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pickup_instant_group_quote_links_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "checkout_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pickup_instant_group_quote_links_instant_quote_id_fkey"
            columns: ["instant_quote_id"]
            isOneToOne: true
            referencedRelation: "pickup_instant_quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pickup_instant_group_quote_links_transport_quote_id_fkey"
            columns: ["transport_quote_id"]
            isOneToOne: true
            referencedRelation: "pickup_transport_quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      pickup_instant_group_requests: {
        Row: {
          customer_id: string
          group_id: string
          request_key: string
          request_payload: NonNullable<Json>
          result: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          customer_id: string
          group_id: string
          request_key: string
          request_payload: NonNullable<Json>
          result: NonNullable<Json>
        }
        Update: {
          customer_id?: string
          group_id?: string
          request_key?: string
          request_payload?: NonNullable<Json>
          result?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "pickup_instant_group_requests_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: true
            referencedRelation: "checkout_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      pickup_instant_payment_closures: {
        Row: {
          amount: number
          closed_at: string
          evidence_reference: string
          group_id: string
          reference: string
          source: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          closed_at?: string
          evidence_reference: string
          group_id: string
          reference: string
          source: string
        }
        Update: {
          amount?: number
          closed_at?: string
          evidence_reference?: string
          group_id?: string
          reference?: string
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "pickup_instant_payment_closures_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: true
            referencedRelation: "checkout_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      pickup_instant_pilot_customers: {
        Row: {
          created_at: string
          customer_id: string
          expires_at: string
          maximum_total: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_id: string
          expires_at: string
          maximum_total?: number
        }
        Update: {
          created_at?: string
          customer_id?: string
          expires_at?: string
          maximum_total?: number
        }
        Relationships: []
      }
      pickup_instant_policy: {
        Row: {
          bundle_preview_enabled: boolean
          confirmation_enabled: boolean
          enabled: boolean
          grouped_review_enabled: boolean
          id: boolean
          order_bridge_enabled: boolean
          payment_connection_enabled: boolean
          pilot_only: boolean
          preview_enabled: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bundle_preview_enabled?: boolean
          confirmation_enabled?: boolean
          enabled?: boolean
          grouped_review_enabled?: boolean
          id?: boolean
          order_bridge_enabled?: boolean
          payment_connection_enabled?: boolean
          pilot_only?: boolean
          preview_enabled?: boolean
          updated_at?: string
        }
        Update: {
          bundle_preview_enabled?: boolean
          confirmation_enabled?: boolean
          enabled?: boolean
          grouped_review_enabled?: boolean
          id?: boolean
          order_bridge_enabled?: boolean
          payment_connection_enabled?: boolean
          pilot_only?: boolean
          preview_enabled?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      pickup_instant_product_profiles: {
        Row: {
          parcel_size: string | null
          product_id: string
          seller_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          parcel_size?: string | null
          product_id: string
          seller_id: string
          updated_at?: string
        }
        Update: {
          parcel_size?: string | null
          product_id?: string
          seller_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pickup_instant_product_profiles_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: true
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pickup_instant_product_profiles_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: true
            referencedRelation: "storefront_product_prices"
            referencedColumns: ["id"]
          },
        ]
      }
      pickup_instant_quotes: {
        Row: {
          address_id: string
          cart_items: Json | null
          created_at: string
          customer_id: string
          expires_at: string
          id: string
          price_snapshot: NonNullable<Json>
          product_id: string
          seller_id: string
          station_id: string
        }
        ComputedFields: never
        Insert: {
          address_id: string
          cart_items?: Json | null
          created_at?: string
          customer_id: string
          expires_at: string
          id?: string
          price_snapshot: NonNullable<Json>
          product_id: string
          seller_id: string
          station_id: string
        }
        Update: {
          address_id?: string
          cart_items?: Json | null
          created_at?: string
          customer_id?: string
          expires_at?: string
          id?: string
          price_snapshot?: NonNullable<Json>
          product_id?: string
          seller_id?: string
          station_id?: string
        }
        Relationships: []
      }
      pickup_instant_transport_rates: {
        Row: {
          enabled: boolean
          large_fee: number
          medium_fee: number
          partnership_id: string
          seller_id: string
          small_fee: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          large_fee: number
          medium_fee: number
          partnership_id: string
          seller_id: string
          small_fee: number
          updated_at?: string
        }
        Update: {
          enabled?: boolean
          large_fee?: number
          medium_fee?: number
          partnership_id?: string
          seller_id?: string
          small_fee?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pickup_instant_transport_rates_partnership_id_fkey"
            columns: ["partnership_id"]
            isOneToOne: true
            referencedRelation: "seller_pickup_partnerships"
            referencedColumns: ["id"]
          },
        ]
      }
      pickup_manual_payout_references: {
        Row: {
          reference: string
          source: string
          source_id: string
        }
        ComputedFields: never
        Insert: {
          reference: string
          source: string
          source_id: string
        }
        Update: {
          reference?: string
          source?: string
          source_id?: string
        }
        Relationships: []
      }
      pickup_messages: {
        Row: {
          body: string
          client_message_id: string
          conversation_id: string
          created_at: string
          id: string
          sender_id: string
          sender_side: string
        }
        ComputedFields: never
        Insert: {
          body: string
          client_message_id: string
          conversation_id: string
          created_at?: string
          id?: string
          sender_id: string
          sender_side: string
        }
        Update: {
          body?: string
          client_message_id?: string
          conversation_id?: string
          created_at?: string
          id?: string
          sender_id?: string
          sender_side?: string
        }
        Relationships: [
          {
            foreignKeyName: "pickup_messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "pickup_conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      pickup_order_assignments: {
        Row: {
          accepted_offer_id: string
          created_at: string
          customer_id: string
          handling_fee: number
          order_id: string
          order_total: number
          parcel_size: string
          partnership_id: string
          priced_items: NonNullable<Json>
          product_subtotal: number
          quote_id: string
          seller_id: string
          station_id: string
          station_snapshot: NonNullable<Json>
          transport_fee: number
        }
        ComputedFields: never
        Insert: {
          accepted_offer_id: string
          created_at?: string
          customer_id: string
          handling_fee: number
          order_id: string
          order_total: number
          parcel_size: string
          partnership_id: string
          priced_items: NonNullable<Json>
          product_subtotal: number
          quote_id: string
          seller_id: string
          station_id: string
          station_snapshot: NonNullable<Json>
          transport_fee: number
        }
        Update: {
          accepted_offer_id?: string
          created_at?: string
          customer_id?: string
          handling_fee?: number
          order_id?: string
          order_total?: number
          parcel_size?: string
          partnership_id?: string
          priced_items?: NonNullable<Json>
          product_subtotal?: number
          quote_id?: string
          seller_id?: string
          station_id?: string
          station_snapshot?: NonNullable<Json>
          transport_fee?: number
        }
        Relationships: [
          {
            foreignKeyName: "pickup_order_assignments_accepted_offer_id_fkey"
            columns: ["accepted_offer_id"]
            isOneToOne: false
            referencedRelation: "pickup_partnership_offer_decisions"
            referencedColumns: ["offer_id"]
          },
          {
            foreignKeyName: "pickup_order_assignments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pickup_order_assignments_partnership_id_fkey"
            columns: ["partnership_id"]
            isOneToOne: false
            referencedRelation: "seller_pickup_partnerships"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pickup_order_assignments_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: true
            referencedRelation: "pickup_transport_quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pickup_order_assignments_station_id_fkey"
            columns: ["station_id"]
            isOneToOne: false
            referencedRelation: "pickup_stations"
            referencedColumns: ["id"]
          },
        ]
      }
      pickup_parcel_events: {
        Row: {
          actor_id: string
          created_at: string
          event_type: string
          id: string
          parcel_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          created_at?: string
          event_type: string
          id?: string
          parcel_id: string
        }
        Update: {
          actor_id?: string
          created_at?: string
          event_type?: string
          id?: string
          parcel_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pickup_parcel_events_parcel_id_fkey"
            columns: ["parcel_id"]
            isOneToOne: false
            referencedRelation: "pickup_parcels"
            referencedColumns: ["id"]
          },
        ]
      }
      pickup_parcels: {
        Row: {
          accepted_offer_id: string
          barcode: string
          created_at: string
          dispatched_at: string | null
          dispatched_by: string | null
          handling_fee: number
          id: string
          order_id: string
          parcel_size: string
          partnership_id: string
          received_at: string | null
          received_by: string | null
          seller_id: string
          station_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          accepted_offer_id: string
          barcode?: string
          created_at?: string
          dispatched_at?: string | null
          dispatched_by?: string | null
          handling_fee: number
          id?: string
          order_id: string
          parcel_size: string
          partnership_id: string
          received_at?: string | null
          received_by?: string | null
          seller_id: string
          station_id: string
          status?: string
        }
        Update: {
          accepted_offer_id?: string
          barcode?: string
          created_at?: string
          dispatched_at?: string | null
          dispatched_by?: string | null
          handling_fee?: number
          id?: string
          order_id?: string
          parcel_size?: string
          partnership_id?: string
          received_at?: string | null
          received_by?: string | null
          seller_id?: string
          station_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "pickup_parcels_accepted_offer_id_fkey"
            columns: ["accepted_offer_id"]
            isOneToOne: false
            referencedRelation: "pickup_partnership_offer_decisions"
            referencedColumns: ["offer_id"]
          },
          {
            foreignKeyName: "pickup_parcels_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pickup_parcels_partnership_id_fkey"
            columns: ["partnership_id"]
            isOneToOne: false
            referencedRelation: "seller_pickup_partnerships"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pickup_parcels_station_id_fkey"
            columns: ["station_id"]
            isOneToOne: false
            referencedRelation: "pickup_stations"
            referencedColumns: ["id"]
          },
        ]
      }
      pickup_partnership_offer_decisions: {
        Row: {
          decided_at: string
          decided_by: string
          decider_side: string
          decision: string
          offer_id: string
        }
        ComputedFields: never
        Insert: {
          decided_at?: string
          decided_by: string
          decider_side: string
          decision: string
          offer_id: string
        }
        Update: {
          decided_at?: string
          decided_by?: string
          decider_side?: string
          decision?: string
          offer_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pickup_partnership_offer_decisions_offer_id_fkey"
            columns: ["offer_id"]
            isOneToOne: true
            referencedRelation: "pickup_partnership_offers"
            referencedColumns: ["id"]
          },
        ]
      }
      pickup_partnership_offers: {
        Row: {
          cod_extra_fee: number | null
          created_at: string
          id: string
          large_parcel_fee: number
          listing_id: string | null
          medium_parcel_fee: number
          note: string | null
          partnership_id: string
          proposed_by: string
          proposer_side: string
          return_fee: number | null
          small_parcel_fee: number
          suspension_count: number
          version_number: number
        }
        ComputedFields: never
        Insert: {
          cod_extra_fee?: number | null
          created_at?: string
          id?: string
          large_parcel_fee: number
          listing_id?: string | null
          medium_parcel_fee: number
          note?: string | null
          partnership_id: string
          proposed_by: string
          proposer_side: string
          return_fee?: number | null
          small_parcel_fee: number
          suspension_count: number
          version_number: number
        }
        Update: {
          cod_extra_fee?: number | null
          created_at?: string
          id?: string
          large_parcel_fee?: number
          listing_id?: string | null
          medium_parcel_fee?: number
          note?: string | null
          partnership_id?: string
          proposed_by?: string
          proposer_side?: string
          return_fee?: number | null
          small_parcel_fee?: number
          suspension_count?: number
          version_number?: number
        }
        Relationships: [
          {
            foreignKeyName: "pickup_partnership_offers_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "pickup_station_listing_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pickup_partnership_offers_partnership_id_fkey"
            columns: ["partnership_id"]
            isOneToOne: false
            referencedRelation: "seller_pickup_partnerships"
            referencedColumns: ["id"]
          },
        ]
      }
      pickup_payment_provider_state: {
        Row: {
          attempt_token: string
          order_id: string
          otp_attempts: number
          stage: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempt_token?: string
          order_id: string
          otp_attempts?: number
          stage: string
          updated_at?: string
        }
        Update: {
          attempt_token?: string
          order_id?: string
          otp_attempts?: number
          stage?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pickup_payment_provider_state_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "pickup_payment_requests"
            referencedColumns: ["order_id"]
          },
        ]
      }
      pickup_payment_requests: {
        Row: {
          amount: number
          channel: string
          customer_id: string
          order_id: string
          payer: string
          reference: string
          reserved_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          channel: string
          customer_id: string
          order_id: string
          payer: string
          reference: string
          reserved_at?: string
        }
        Update: {
          amount?: number
          channel?: string
          customer_id?: string
          order_id?: string
          payer?: string
          reference?: string
          reserved_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pickup_payment_requests_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "pickup_order_assignments"
            referencedColumns: ["order_id"]
          },
        ]
      }
      pickup_seller_escrow_releases: {
        Row: {
          amount: number
          item_id: string
          order_id: string
          released_at: string
          seller_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          item_id: string
          order_id: string
          released_at?: string
          seller_id: string
        }
        Update: {
          amount?: number
          item_id?: string
          order_id?: string
          released_at?: string
          seller_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pickup_seller_escrow_releases_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: true
            referencedRelation: "order_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pickup_seller_escrow_releases_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "pickup_order_assignments"
            referencedColumns: ["order_id"]
          },
        ]
      }
      pickup_settings: {
        Row: {
          cod_enabled: boolean
          collection_verification_enabled: boolean
          first_time_cod_limit: number
          handling_fee: number
          holding_period_days: number
          id: boolean
          marketplace_max_fee: number
          parcel_operations_enabled: boolean
          partner_checkout_enabled: boolean
          partner_cod_checkout_enabled: boolean
          partner_cod_preparation_enabled: boolean
          partner_payment_enabled: boolean
          partner_seller_release_enabled: boolean
          quote_requests_enabled: boolean
          require_customer_verification: boolean
          return_after_days: number
          station_earnings_release_enabled: boolean
          station_withdrawals_enabled: boolean
          transport_markup_percent: number
          transport_settlement_enabled: boolean
          updated_at: string
          updated_by: string | null
          verification_method: string
        }
        ComputedFields: never
        Insert: {
          cod_enabled?: boolean
          collection_verification_enabled?: boolean
          first_time_cod_limit?: number
          handling_fee?: number
          holding_period_days?: number
          id?: boolean
          marketplace_max_fee?: number
          parcel_operations_enabled?: boolean
          partner_checkout_enabled?: boolean
          partner_cod_checkout_enabled?: boolean
          partner_cod_preparation_enabled?: boolean
          partner_payment_enabled?: boolean
          partner_seller_release_enabled?: boolean
          quote_requests_enabled?: boolean
          require_customer_verification?: boolean
          return_after_days?: number
          station_earnings_release_enabled?: boolean
          station_withdrawals_enabled?: boolean
          transport_markup_percent?: number
          transport_settlement_enabled?: boolean
          updated_at?: string
          updated_by?: string | null
          verification_method?: string
        }
        Update: {
          cod_enabled?: boolean
          collection_verification_enabled?: boolean
          first_time_cod_limit?: number
          handling_fee?: number
          holding_period_days?: number
          id?: boolean
          marketplace_max_fee?: number
          parcel_operations_enabled?: boolean
          partner_checkout_enabled?: boolean
          partner_cod_checkout_enabled?: boolean
          partner_cod_preparation_enabled?: boolean
          partner_payment_enabled?: boolean
          partner_seller_release_enabled?: boolean
          quote_requests_enabled?: boolean
          require_customer_verification?: boolean
          return_after_days?: number
          station_earnings_release_enabled?: boolean
          station_withdrawals_enabled?: boolean
          transport_markup_percent?: number
          transport_settlement_enabled?: boolean
          updated_at?: string
          updated_by?: string | null
          verification_method?: string
        }
        Relationships: []
      }
      pickup_station_admin_log: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          id: string
          new_status: string | null
          old_status: string | null
          reason: string | null
          station_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          id?: string
          new_status?: string | null
          old_status?: string | null
          reason?: string | null
          station_id: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          id?: string
          new_status?: string | null
          old_status?: string | null
          reason?: string | null
          station_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pickup_station_admin_log_station_id_fkey"
            columns: ["station_id"]
            isOneToOne: false
            referencedRelation: "pickup_stations"
            referencedColumns: ["id"]
          },
        ]
      }
      pickup_station_earning_releases: {
        Row: {
          order_id: string
          released_at: string
          released_by: string
        }
        ComputedFields: never
        Insert: {
          order_id: string
          released_at?: string
          released_by: string
        }
        Update: {
          order_id?: string
          released_at?: string
          released_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "pickup_station_earning_releases_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "pickup_station_earnings"
            referencedColumns: ["order_id"]
          },
        ]
      }
      pickup_station_earnings: {
        Row: {
          amount: number
          earned_at: string
          order_id: string
          parcel_id: string
          station_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          earned_at: string
          order_id: string
          parcel_id: string
          station_id: string
        }
        Update: {
          amount?: number
          earned_at?: string
          order_id?: string
          parcel_id?: string
          station_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pickup_station_earnings_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "pickup_order_assignments"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "pickup_station_earnings_parcel_id_fkey"
            columns: ["parcel_id"]
            isOneToOne: true
            referencedRelation: "pickup_collection_proofs"
            referencedColumns: ["parcel_id"]
          },
          {
            foreignKeyName: "pickup_station_earnings_station_id_fkey"
            columns: ["station_id"]
            isOneToOne: false
            referencedRelation: "pickup_stations"
            referencedColumns: ["id"]
          },
        ]
      }
      pickup_station_listing_versions: {
        Row: {
          accepting_partnerships: boolean
          cod_extra_fee: number | null
          created_at: string
          created_by: string
          id: string
          large_parcel_fee: number
          medium_parcel_fee: number
          public_description: string
          public_phone: string
          return_fee: number | null
          share_map_pin: boolean
          small_parcel_fee: number
          station_id: string
          suspension_count: number
          version_number: number
        }
        ComputedFields: never
        Insert: {
          accepting_partnerships?: boolean
          cod_extra_fee?: number | null
          created_at?: string
          created_by: string
          id?: string
          large_parcel_fee: number
          medium_parcel_fee: number
          public_description?: string
          public_phone: string
          return_fee?: number | null
          share_map_pin?: boolean
          small_parcel_fee: number
          station_id: string
          suspension_count: number
          version_number: number
        }
        Update: {
          accepting_partnerships?: boolean
          cod_extra_fee?: number | null
          created_at?: string
          created_by?: string
          id?: string
          large_parcel_fee?: number
          medium_parcel_fee?: number
          public_description?: string
          public_phone?: string
          return_fee?: number | null
          share_map_pin?: boolean
          small_parcel_fee?: number
          station_id?: string
          suspension_count?: number
          version_number?: number
        }
        Relationships: [
          {
            foreignKeyName: "pickup_station_listing_versions_station_id_fkey"
            columns: ["station_id"]
            isOneToOne: false
            referencedRelation: "pickup_stations"
            referencedColumns: ["id"]
          },
        ]
      }
      pickup_station_members: {
        Row: {
          accepted_at: string | null
          approved_at: string | null
          created_at: string
          display_name: string
          id: string
          invitation_expires_at: string | null
          invitation_hash: string | null
          invited_by: string | null
          role: string
          station_id: string
          status: string
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          approved_at?: string | null
          created_at?: string
          display_name: string
          id?: string
          invitation_expires_at?: string | null
          invitation_hash?: string | null
          invited_by?: string | null
          role: string
          station_id: string
          status: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          accepted_at?: string | null
          approved_at?: string | null
          created_at?: string
          display_name?: string
          id?: string
          invitation_expires_at?: string | null
          invitation_hash?: string | null
          invited_by?: string | null
          role?: string
          station_id?: string
          status?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pickup_station_members_station_id_fkey"
            columns: ["station_id"]
            isOneToOne: false
            referencedRelation: "pickup_stations"
            referencedColumns: ["id"]
          },
        ]
      }
      pickup_station_verification_tokens: {
        Row: {
          issued_at: string
          issued_by: string
          station_id: string
          verification_token: string
        }
        ComputedFields: never
        Insert: {
          issued_at?: string
          issued_by: string
          station_id: string
          verification_token: string
        }
        Update: {
          issued_at?: string
          issued_by?: string
          station_id?: string
          verification_token?: string
        }
        Relationships: [
          {
            foreignKeyName: "pickup_station_verification_tokens_station_id_fkey"
            columns: ["station_id"]
            isOneToOne: true
            referencedRelation: "pickup_stations"
            referencedColumns: ["id"]
          },
        ]
      }
      pickup_station_withdrawal_events: {
        Row: {
          actor_id: string
          created_at: string
          note: string | null
          status: string
          withdrawal_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          created_at?: string
          note?: string | null
          status: string
          withdrawal_id: string
        }
        Update: {
          actor_id?: string
          created_at?: string
          note?: string | null
          status?: string
          withdrawal_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pickup_station_withdrawal_events_withdrawal_id_fkey"
            columns: ["withdrawal_id"]
            isOneToOne: false
            referencedRelation: "pickup_station_withdrawals"
            referencedColumns: ["id"]
          },
        ]
      }
      pickup_station_withdrawals: {
        Row: {
          account_name: string
          account_number: string
          amount: number
          created_at: string
          id: string
          network: string
          owner_id: string
          payout_reference: string | null
          request_key: string
          station_id: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_name: string
          account_number: string
          amount: number
          created_at?: string
          id?: string
          network: string
          owner_id: string
          payout_reference?: string | null
          request_key: string
          station_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          account_name?: string
          account_number?: string
          amount?: number
          created_at?: string
          id?: string
          network?: string
          owner_id?: string
          payout_reference?: string | null
          request_key?: string
          station_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pickup_station_withdrawals_station_id_fkey"
            columns: ["station_id"]
            isOneToOne: false
            referencedRelation: "pickup_stations"
            referencedColumns: ["id"]
          },
        ]
      }
      pickup_stations: {
        Row: {
          alt_phone: string | null
          approved_at: string | null
          approved_by: string | null
          business_name: string
          collection_services: string[]
          community: string | null
          contact_phone: string
          created_at: string
          district: string
          email: string | null
          ghanapost_gps: string | null
          id: string
          latitude: number | null
          logo_url: string | null
          longitude: number | null
          max_parcel_capacity: number
          opening_hours: NonNullable<Json>
          operating_days: string[]
          owner_user_id: string
          photo_urls: string[]
          physical_address: string
          region: string
          review_reason: string | null
          station_code: string
          status: string
          submitted_at: string | null
          suspension_reason: string | null
          town: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          alt_phone?: string | null
          approved_at?: string | null
          approved_by?: string | null
          business_name: string
          collection_services?: string[]
          community?: string | null
          contact_phone: string
          created_at?: string
          district: string
          email?: string | null
          ghanapost_gps?: string | null
          id?: string
          latitude?: number | null
          logo_url?: string | null
          longitude?: number | null
          max_parcel_capacity?: number
          opening_hours?: NonNullable<Json>
          operating_days?: string[]
          owner_user_id: string
          photo_urls?: string[]
          physical_address: string
          region: string
          review_reason?: string | null
          station_code?: string
          status?: string
          submitted_at?: string | null
          suspension_reason?: string | null
          town: string
          updated_at?: string
        }
        Update: {
          alt_phone?: string | null
          approved_at?: string | null
          approved_by?: string | null
          business_name?: string
          collection_services?: string[]
          community?: string | null
          contact_phone?: string
          created_at?: string
          district?: string
          email?: string | null
          ghanapost_gps?: string | null
          id?: string
          latitude?: number | null
          logo_url?: string | null
          longitude?: number | null
          max_parcel_capacity?: number
          opening_hours?: NonNullable<Json>
          operating_days?: string[]
          owner_user_id?: string
          photo_urls?: string[]
          physical_address?: string
          region?: string
          review_reason?: string | null
          station_code?: string
          status?: string
          submitted_at?: string | null
          suspension_reason?: string | null
          town?: string
          updated_at?: string
        }
        Relationships: []
      }
      pickup_transport_claim_events: {
        Row: {
          actor_id: string
          created_at: string
          note: string
          order_id: string
          payout_reference: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          created_at?: string
          note: string
          order_id: string
          payout_reference?: string | null
          status: string
        }
        Update: {
          actor_id?: string
          created_at?: string
          note?: string
          order_id?: string
          payout_reference?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "pickup_transport_claim_events_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "pickup_transport_claims"
            referencedColumns: ["order_id"]
          },
        ]
      }
      pickup_transport_claims: {
        Row: {
          account_name: string
          account_number: string
          actual_amount: number
          booking_reference: string
          carrier_name: string
          created_at: string
          evidence_note: string
          network: string
          order_id: string
          quoted_amount: number
          receipt_reference: string
          seller_id: string
          station_id: string
        }
        ComputedFields: never
        Insert: {
          account_name: string
          account_number: string
          actual_amount: number
          booking_reference: string
          carrier_name: string
          created_at?: string
          evidence_note: string
          network: string
          order_id: string
          quoted_amount: number
          receipt_reference: string
          seller_id: string
          station_id: string
        }
        Update: {
          account_name?: string
          account_number?: string
          actual_amount?: number
          booking_reference?: string
          carrier_name?: string
          created_at?: string
          evidence_note?: string
          network?: string
          order_id?: string
          quoted_amount?: number
          receipt_reference?: string
          seller_id?: string
          station_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pickup_transport_claims_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "pickup_order_assignments"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "pickup_transport_claims_station_id_fkey"
            columns: ["station_id"]
            isOneToOne: false
            referencedRelation: "pickup_stations"
            referencedColumns: ["id"]
          },
        ]
      }
      pickup_transport_quotes: {
        Row: {
          accepted_offer_id: string
          carrier_name: string | null
          carrier_reference: string | null
          created_at: string
          customer_id: string
          handling_fee: number | null
          id: string
          instant_quote_id: string | null
          items: NonNullable<Json>
          parcel_size: string | null
          partnership_id: string
          quote_expires_at: string | null
          quoted_at: string | null
          request_expires_at: string
          seller_id: string
          station_id: string
          status: string
          transport_fee: number | null
        }
        ComputedFields: never
        Insert: {
          accepted_offer_id: string
          carrier_name?: string | null
          carrier_reference?: string | null
          created_at?: string
          customer_id: string
          handling_fee?: number | null
          id?: string
          instant_quote_id?: string | null
          items: NonNullable<Json>
          parcel_size?: string | null
          partnership_id: string
          quote_expires_at?: string | null
          quoted_at?: string | null
          request_expires_at: string
          seller_id: string
          station_id: string
          status?: string
          transport_fee?: number | null
        }
        Update: {
          accepted_offer_id?: string
          carrier_name?: string | null
          carrier_reference?: string | null
          created_at?: string
          customer_id?: string
          handling_fee?: number | null
          id?: string
          instant_quote_id?: string | null
          items?: NonNullable<Json>
          parcel_size?: string | null
          partnership_id?: string
          quote_expires_at?: string | null
          quoted_at?: string | null
          request_expires_at?: string
          seller_id?: string
          station_id?: string
          status?: string
          transport_fee?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "pickup_transport_quotes_accepted_offer_id_fkey"
            columns: ["accepted_offer_id"]
            isOneToOne: false
            referencedRelation: "pickup_partnership_offer_decisions"
            referencedColumns: ["offer_id"]
          },
          {
            foreignKeyName: "pickup_transport_quotes_instant_quote_id_fkey"
            columns: ["instant_quote_id"]
            isOneToOne: false
            referencedRelation: "pickup_instant_quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pickup_transport_quotes_partnership_id_fkey"
            columns: ["partnership_id"]
            isOneToOne: false
            referencedRelation: "seller_pickup_partnerships"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pickup_transport_quotes_station_id_fkey"
            columns: ["station_id"]
            isOneToOne: false
            referencedRelation: "pickup_stations"
            referencedColumns: ["id"]
          },
        ]
      }
      pos_sales: {
        Row: {
          cashier_name: string | null
          cashier_user_id: string | null
          created_at: string
          customer_name: string | null
          customer_phone: string | null
          discount: number
          id: string
          items: NonNullable<Json>
          payment_method: string
          receipt_number: string
          seller_id: string
          staff_membership_id: string | null
          staff_request_hash: string | null
          staff_request_id: string | null
          staff_shift_id: string | null
          subtotal: number
          total: number
          staff_pos_receipt: Json | null
        }
        ComputedFields: "staff_pos_receipt"
        Insert: {
          cashier_name?: string | null
          cashier_user_id?: string | null
          created_at?: string
          customer_name?: string | null
          customer_phone?: string | null
          discount?: number
          id?: string
          items?: NonNullable<Json>
          payment_method?: string
          receipt_number: string
          seller_id: string
          staff_membership_id?: string | null
          staff_request_hash?: string | null
          staff_request_id?: string | null
          staff_shift_id?: string | null
          subtotal?: number
          total?: number
        }
        Update: {
          cashier_name?: string | null
          cashier_user_id?: string | null
          created_at?: string
          customer_name?: string | null
          customer_phone?: string | null
          discount?: number
          id?: string
          items?: NonNullable<Json>
          payment_method?: string
          receipt_number?: string
          seller_id?: string
          staff_membership_id?: string | null
          staff_request_hash?: string | null
          staff_request_id?: string | null
          staff_shift_id?: string | null
          subtotal?: number
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "pos_sales_staff_shift_id_fkey"
            columns: ["staff_shift_id"]
            isOneToOne: false
            referencedRelation: "staff_pos_shifts"
            referencedColumns: ["id"]
          },
        ]
      }
      pos_scanner_messages: {
        Row: {
          barcode: string
          claimed_at: string | null
          completed_at: string | null
          created_at: string
          result_message: string | null
          result_ok: boolean | null
          scan_id: string
          session_token: string
          status: string
        }
        ComputedFields: never
        Insert: {
          barcode: string
          claimed_at?: string | null
          completed_at?: string | null
          created_at?: string
          result_message?: string | null
          result_ok?: boolean | null
          scan_id: string
          session_token: string
          status?: string
        }
        Update: {
          barcode?: string
          claimed_at?: string | null
          completed_at?: string | null
          created_at?: string
          result_message?: string | null
          result_ok?: boolean | null
          scan_id?: string
          session_token?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "pos_scanner_messages_session_token_fkey"
            columns: ["session_token"]
            isOneToOne: false
            referencedRelation: "pos_scanner_sessions"
            referencedColumns: ["token"]
          },
        ]
      }
      pos_scanner_sessions: {
        Row: {
          approved_at: string | null
          created_at: string
          desktop_key: string
          expires_at: string
          pairing_pin: string | null
          phone_key: string | null
          revoked_at: string | null
          seller_id: string
          staff_access_version: string | null
          staff_membership_id: string | null
          token: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          created_at?: string
          desktop_key: string
          expires_at?: string
          pairing_pin?: string | null
          phone_key?: string | null
          revoked_at?: string | null
          seller_id: string
          staff_access_version?: string | null
          staff_membership_id?: string | null
          token: string
        }
        Update: {
          approved_at?: string | null
          created_at?: string
          desktop_key?: string
          expires_at?: string
          pairing_pin?: string | null
          phone_key?: string | null
          revoked_at?: string | null
          seller_id?: string
          staff_access_version?: string | null
          staff_membership_id?: string | null
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "pos_scanner_sessions_staff_membership_id_fkey"
            columns: ["staff_membership_id"]
            isOneToOne: false
            referencedRelation: "store_staff_memberships"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          approval_status: string
          barcode: string | null
          category: string | null
          created_at: string
          description: string | null
          discount: number | null
          id: string
          image_url: string | null
          image_urls: string[]
          name: string
          old_price: number | null
          price: number
          product_type: string
          seller_id: string | null
          stock: number
          subcategory_id: string | null
        }
        ComputedFields: never
        Insert: {
          approval_status?: string
          barcode?: string | null
          category?: string | null
          created_at?: string
          description?: string | null
          discount?: number | null
          id?: string
          image_url?: string | null
          image_urls?: string[]
          name: string
          old_price?: number | null
          price: number
          product_type?: string
          seller_id?: string | null
          stock?: number
          subcategory_id?: string | null
        }
        Update: {
          approval_status?: string
          barcode?: string | null
          category?: string | null
          created_at?: string
          description?: string | null
          discount?: number | null
          id?: string
          image_url?: string | null
          image_urls?: string[]
          name?: string
          old_price?: number | null
          price?: number
          product_type?: string
          seller_id?: string | null
          stock?: number
          subcategory_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "products_subcategory_fk"
            columns: ["subcategory_id", "category"]
            isOneToOne: false
            referencedRelation: "category_subcategories"
            referencedColumns: ["id", "category_name"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          display_name: string | null
          email: string | null
          id: string
          last_seen_at: string | null
          phone: string | null
          phone_verified_at: string | null
          terms_accepted_at: string | null
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          email?: string | null
          id: string
          last_seen_at?: string | null
          phone?: string | null
          phone_verified_at?: string | null
          terms_accepted_at?: string | null
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          email?: string | null
          id?: string
          last_seen_at?: string | null
          phone?: string | null
          phone_verified_at?: string | null
          terms_accepted_at?: string | null
        }
        Relationships: []
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          p256dh: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: string
          p256dh: string
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          p256dh?: string
          user_id?: string
        }
        Relationships: []
      }
      referral_codes: {
        Row: {
          code: string
          created_at: string
          id: string
          is_active: boolean
          updated_at: string
          user_id: string
          user_type: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          id?: string
          is_active?: boolean
          updated_at?: string
          user_id: string
          user_type: string
        }
        Update: {
          code?: string
          created_at?: string
          id?: string
          is_active?: boolean
          updated_at?: string
          user_id?: string
          user_type?: string
        }
        Relationships: []
      }
      referral_events: {
        Row: {
          created_at: string
          currency: string
          event_type: string
          id: string
          qualification_amount: number | null
          qualified_at: string | null
          qualified_order_id: string | null
          referral_code_id: string
          referred_user_id: string
          referred_user_type: string
          referrer_user_id: string
          source: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          currency?: string
          event_type: string
          id?: string
          qualification_amount?: number | null
          qualified_at?: string | null
          qualified_order_id?: string | null
          referral_code_id: string
          referred_user_id: string
          referred_user_type: string
          referrer_user_id: string
          source?: string | null
          status?: string
        }
        Update: {
          created_at?: string
          currency?: string
          event_type?: string
          id?: string
          qualification_amount?: number | null
          qualified_at?: string | null
          qualified_order_id?: string | null
          referral_code_id?: string
          referred_user_id?: string
          referred_user_type?: string
          referrer_user_id?: string
          source?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "referral_events_qualified_order_id_fkey"
            columns: ["qualified_order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referral_events_referral_code_id_fkey"
            columns: ["referral_code_id"]
            isOneToOne: false
            referencedRelation: "referral_codes"
            referencedColumns: ["id"]
          },
        ]
      }
      referral_settings: {
        Row: {
          currency: string
          customer_min_order_amount: number
          customer_referrer_reward: number
          enabled: boolean
          id: boolean
          seller_referrer_reward: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          currency?: string
          customer_min_order_amount?: number
          customer_referrer_reward?: number
          enabled?: boolean
          id?: boolean
          seller_referrer_reward?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          currency?: string
          customer_min_order_amount?: number
          customer_referrer_reward?: number
          enabled?: boolean
          id?: boolean
          seller_referrer_reward?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      restaurant_plan_assignment_events: {
        Row: {
          action: string
          actor: string
          after_value: NonNullable<Json>
          before_value: Json | null
          created_at: string
          id: string
          seller_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor: string
          after_value: NonNullable<Json>
          before_value?: Json | null
          created_at?: string
          id?: string
          seller_id: string
        }
        Update: {
          action?: string
          actor?: string
          after_value?: NonNullable<Json>
          before_value?: Json | null
          created_at?: string
          id?: string
          seller_id?: string
        }
        Relationships: []
      }
      restaurant_plan_assignments: {
        Row: {
          expires_at: string
          features: NonNullable<Json>
          plan_id: string
          plan_name: string
          revoked: boolean
          seller_id: string
          table_limit: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          expires_at: string
          features: NonNullable<Json>
          plan_id: string
          plan_name: string
          revoked?: boolean
          seller_id: string
          table_limit: number
          updated_at?: string
        }
        Update: {
          expires_at?: string
          features?: NonNullable<Json>
          plan_id?: string
          plan_name?: string
          revoked?: boolean
          seller_id?: string
          table_limit?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "restaurant_plan_assignments_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "restaurant_subscription_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      restaurant_subscription_plan_events: {
        Row: {
          actor: string
          after_value: NonNullable<Json>
          before_value: NonNullable<Json>
          created_at: string
          id: string
          plan_id: string
        }
        ComputedFields: never
        Insert: {
          actor: string
          after_value: NonNullable<Json>
          before_value: NonNullable<Json>
          created_at?: string
          id?: string
          plan_id: string
        }
        Update: {
          actor?: string
          after_value?: NonNullable<Json>
          before_value?: NonNullable<Json>
          created_at?: string
          id?: string
          plan_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "restaurant_subscription_plan_events_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "restaurant_subscription_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      restaurant_subscription_plans: {
        Row: {
          branch_limit: number
          features: NonNullable<Json>
          id: string
          monthly_price: number
          name: string
          preview_visible: boolean
          sms_allowance: number
          sort_order: number
          staff_limit: number
          table_limit: number
          trial_days: number
          updated_at: string
          yearly_price: number | null
        }
        ComputedFields: never
        Insert: {
          branch_limit: number
          features: NonNullable<Json>
          id: string
          monthly_price: number
          name: string
          preview_visible?: boolean
          sms_allowance: number
          sort_order: number
          staff_limit: number
          table_limit: number
          trial_days: number
          updated_at?: string
          yearly_price?: number | null
        }
        Update: {
          branch_limit?: number
          features?: NonNullable<Json>
          id?: string
          monthly_price?: number
          name?: string
          preview_visible?: boolean
          sms_allowance?: number
          sort_order?: number
          staff_limit?: number
          table_limit?: number
          trial_days?: number
          updated_at?: string
          yearly_price?: number | null
        }
        Relationships: []
      }
      reviews: {
        Row: {
          body: string | null
          created_at: string
          id: string
          order_item_id: string | null
          product_id: string
          rating: number
          seller_id: string | null
          seller_replied_at: string | null
          seller_reply: string | null
          updated_at: string
          user_id: string
          verified_purchase: boolean
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          created_at?: string
          id?: string
          order_item_id?: string | null
          product_id: string
          rating: number
          seller_id?: string | null
          seller_replied_at?: string | null
          seller_reply?: string | null
          updated_at?: string
          user_id: string
          verified_purchase?: boolean
        }
        Update: {
          body?: string | null
          created_at?: string
          id?: string
          order_item_id?: string | null
          product_id?: string
          rating?: number
          seller_id?: string | null
          seller_replied_at?: string | null
          seller_reply?: string | null
          updated_at?: string
          user_id?: string
          verified_purchase?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "reviews_order_item_id_fkey"
            columns: ["order_item_id"]
            isOneToOne: false
            referencedRelation: "order_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reviews_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reviews_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "storefront_product_prices"
            referencedColumns: ["id"]
          },
        ]
      }
      seller_follows: {
        Row: {
          created_at: string
          follower_id: string
          seller_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          follower_id: string
          seller_id: string
        }
        Update: {
          created_at?: string
          follower_id?: string
          seller_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "seller_follows_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "seller_profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      seller_pickup_partnerships: {
        Row: {
          decided_at: string | null
          decided_by: string | null
          id: string
          note: string | null
          requested_at: string
          requested_by: string
          seller_id: string
          station_id: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          note?: string | null
          requested_at?: string
          requested_by: string
          seller_id: string
          station_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          note?: string | null
          requested_at?: string
          requested_by?: string
          seller_id?: string
          station_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "seller_pickup_partnerships_station_id_fkey"
            columns: ["station_id"]
            isOneToOne: false
            referencedRelation: "pickup_stations"
            referencedColumns: ["id"]
          },
        ]
      }
      seller_profiles: {
        Row: {
          banner_url: string | null
          bio: string | null
          business_category: string | null
          created_at: string
          deliver_all_regions: boolean
          door_delivery_fee: number
          location: string | null
          logo_url: string | null
          phone: string | null
          pickup_enabled: boolean
          pickup_fee: number
          pickup_latitude: number | null
          pickup_longitude: number | null
          pickup_region: string | null
          pickup_station: string | null
          shop_name: string
          slug: string | null
          status: string
          store_region: string | null
          updated_at: string
          user_id: string
          verification_note: string | null
          verification_requested_at: string | null
          verification_status: string
          verified_at: string | null
          verified_by: string | null
          whatsapp_number: string | null
        }
        ComputedFields: never
        Insert: {
          banner_url?: string | null
          bio?: string | null
          business_category?: string | null
          created_at?: string
          deliver_all_regions?: boolean
          door_delivery_fee?: number
          location?: string | null
          logo_url?: string | null
          phone?: string | null
          pickup_enabled?: boolean
          pickup_fee?: number
          pickup_latitude?: number | null
          pickup_longitude?: number | null
          pickup_region?: string | null
          pickup_station?: string | null
          shop_name: string
          slug?: string | null
          status?: string
          store_region?: string | null
          updated_at?: string
          user_id: string
          verification_note?: string | null
          verification_requested_at?: string | null
          verification_status?: string
          verified_at?: string | null
          verified_by?: string | null
          whatsapp_number?: string | null
        }
        Update: {
          banner_url?: string | null
          bio?: string | null
          business_category?: string | null
          created_at?: string
          deliver_all_regions?: boolean
          door_delivery_fee?: number
          location?: string | null
          logo_url?: string | null
          phone?: string | null
          pickup_enabled?: boolean
          pickup_fee?: number
          pickup_latitude?: number | null
          pickup_longitude?: number | null
          pickup_region?: string | null
          pickup_station?: string | null
          shop_name?: string
          slug?: string | null
          status?: string
          store_region?: string | null
          updated_at?: string
          user_id?: string
          verification_note?: string | null
          verification_requested_at?: string | null
          verification_status?: string
          verified_at?: string | null
          verified_by?: string | null
          whatsapp_number?: string | null
        }
        Relationships: []
      }
      seller_regional_delivery: {
        Row: {
          cod_enabled: boolean
          delivery_days: number
          delivery_enabled: boolean
          delivery_fee: number
          region: string
          seller_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cod_enabled?: boolean
          delivery_days?: number
          delivery_enabled?: boolean
          delivery_fee?: number
          region: string
          seller_id: string
          updated_at?: string
        }
        Update: {
          cod_enabled?: boolean
          delivery_days?: number
          delivery_enabled?: boolean
          delivery_fee?: number
          region?: string
          seller_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "seller_regional_delivery_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "seller_profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      seller_subscriptions: {
        Row: {
          created_at: string
          expires_at: string | null
          id: string
          payment_reference: string | null
          plan: Database["public"]["Enums"]["subscription_plan"]
          started_at: string
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at?: string | null
          id?: string
          payment_reference?: string | null
          plan?: Database["public"]["Enums"]["subscription_plan"]
          started_at?: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string | null
          id?: string
          payment_reference?: string | null
          plan?: Database["public"]["Enums"]["subscription_plan"]
          started_at?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      seller_verification_log: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          id: string
          new_status: string
          note: string | null
          old_status: string | null
          seller_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          id?: string
          new_status: string
          note?: string | null
          old_status?: string | null
          seller_id: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          id?: string
          new_status?: string
          note?: string | null
          old_status?: string | null
          seller_id?: string
        }
        Relationships: []
      }
      seller_wallets: {
        Row: {
          balance: number
          commission_paid: number
          created_at: string
          escrow: number
          pending: number
          total_earned: number
          total_withdrawn: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          balance?: number
          commission_paid?: number
          created_at?: string
          escrow?: number
          pending?: number
          total_earned?: number
          total_withdrawn?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          balance?: number
          commission_paid?: number
          created_at?: string
          escrow?: number
          pending?: number
          total_earned?: number
          total_withdrawn?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      settings: {
        Row: {
          key: string
          updated_at: string
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          key: string
          updated_at?: string
          value: NonNullable<Json>
        }
        Update: {
          key?: string
          updated_at?: string
          value?: NonNullable<Json>
        }
        Relationships: []
      }
      shop_collection_challenges: {
        Row: {
          attempts: number
          code_hash: string
          consumed_at: string | null
          customer_id: string
          expires_at: string
          id: string
          issued_at: string
          order_id: string
          revoked_at: string | null
          salt: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          code_hash: string
          consumed_at?: string | null
          customer_id: string
          expires_at: string
          id?: string
          issued_at?: string
          order_id: string
          revoked_at?: string | null
          salt?: string
        }
        Update: {
          attempts?: number
          code_hash?: string
          consumed_at?: string | null
          customer_id?: string
          expires_at?: string
          id?: string
          issued_at?: string
          order_id?: string
          revoked_at?: string | null
          salt?: string
        }
        Relationships: [
          {
            foreignKeyName: "shop_collection_challenges_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_collection_proofs: {
        Row: {
          amount_collected: number
          challenge_id: string
          collected_at: string
          customer_id: string
          order_id: string
          payment_channel: string
          seller_id: string
        }
        ComputedFields: never
        Insert: {
          amount_collected: number
          challenge_id: string
          collected_at?: string
          customer_id: string
          order_id: string
          payment_channel: string
          seller_id: string
        }
        Update: {
          amount_collected?: number
          challenge_id?: string
          collected_at?: string
          customer_id?: string
          order_id?: string
          payment_channel?: string
          seller_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shop_collection_proofs_challenge_id_fkey"
            columns: ["challenge_id"]
            isOneToOne: true
            referencedRelation: "shop_collection_challenges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_collection_proofs_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_collection_requests: {
        Row: {
          created_at: string
          customer_id: string
          order_id: string
          request_key: string
          request_payload: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_id: string
          order_id: string
          request_key: string
          request_payload: NonNullable<Json>
        }
        Update: {
          created_at?: string
          customer_id?: string
          order_id?: string
          request_key?: string
          request_payload?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "shop_collection_requests_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_pos_shifts: {
        Row: {
          card_sales: number | null
          cash_sales: number | null
          cash_variance: number | null
          cashier_name: string
          cashier_user_id: string
          closed_at: string | null
          closed_by: string | null
          closing_cash: number | null
          closing_note: string | null
          expected_cash: number | null
          id: string
          membership_id: string
          momo_sales: number | null
          opened_at: string
          opening_cash: number
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          sales_count: number | null
          seller_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          card_sales?: number | null
          cash_sales?: number | null
          cash_variance?: number | null
          cashier_name: string
          cashier_user_id: string
          closed_at?: string | null
          closed_by?: string | null
          closing_cash?: number | null
          closing_note?: string | null
          expected_cash?: number | null
          id: string
          membership_id: string
          momo_sales?: number | null
          opened_at?: string
          opening_cash: number
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          sales_count?: number | null
          seller_id: string
          status?: string
        }
        Update: {
          card_sales?: number | null
          cash_sales?: number | null
          cash_variance?: number | null
          cashier_name?: string
          cashier_user_id?: string
          closed_at?: string | null
          closed_by?: string | null
          closing_cash?: number | null
          closing_note?: string | null
          expected_cash?: number | null
          id?: string
          membership_id?: string
          momo_sales?: number | null
          opened_at?: string
          opening_cash?: number
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          sales_count?: number | null
          seller_id?: string
          status?: string
        }
        Relationships: []
      }
      store_staff_memberships: {
        Row: {
          accepted_at: string | null
          approved_at: string | null
          created_at: string
          employee_name: string
          employee_user_id: string | null
          id: string
          invitation_expires_at: string
          invitation_hash: string | null
          revoked_at: string | null
          role: string
          scanner_access_version: string
          seller_id: string
          status: string
          suspended_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          approved_at?: string | null
          created_at?: string
          employee_name: string
          employee_user_id?: string | null
          id?: string
          invitation_expires_at: string
          invitation_hash?: string | null
          revoked_at?: string | null
          role?: string
          scanner_access_version?: string
          seller_id: string
          status?: string
          suspended_at?: string | null
          updated_at?: string
        }
        Update: {
          accepted_at?: string | null
          approved_at?: string | null
          created_at?: string
          employee_name?: string
          employee_user_id?: string | null
          id?: string
          invitation_expires_at?: string
          invitation_hash?: string | null
          revoked_at?: string | null
          role?: string
          scanner_access_version?: string
          seller_id?: string
          status?: string
          suspended_at?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      subscription_payment_intents: {
        Row: {
          activated_at: string | null
          amount: number
          channel: string | null
          created_at: string
          currency: string
          duration_days: number
          payer: string | null
          period_end: string | null
          plan: Database["public"]["Enums"]["subscription_plan"]
          provider: string
          reference: string
          review_reason: string | null
          status: string
          updated_at: string
          user_id: string
          verified_amount: number | null
          verified_at: string | null
        }
        ComputedFields: never
        Insert: {
          activated_at?: string | null
          amount: number
          channel?: string | null
          created_at?: string
          currency?: string
          duration_days?: number
          payer?: string | null
          period_end?: string | null
          plan: Database["public"]["Enums"]["subscription_plan"]
          provider: string
          reference: string
          review_reason?: string | null
          status?: string
          updated_at?: string
          user_id: string
          verified_amount?: number | null
          verified_at?: string | null
        }
        Update: {
          activated_at?: string | null
          amount?: number
          channel?: string | null
          created_at?: string
          currency?: string
          duration_days?: number
          payer?: string | null
          period_end?: string | null
          plan?: Database["public"]["Enums"]["subscription_plan"]
          provider?: string
          reference?: string
          review_reason?: string | null
          status?: string
          updated_at?: string
          user_id?: string
          verified_amount?: number | null
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "subscription_payment_intents_plan_fkey"
            columns: ["plan"]
            isOneToOne: false
            referencedRelation: "subscription_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      subscription_payments: {
        Row: {
          amount: number
          created_at: string
          id: string
          period_end: string | null
          plan: Database["public"]["Enums"]["subscription_plan"]
          reference: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          id?: string
          period_end?: string | null
          plan: Database["public"]["Enums"]["subscription_plan"]
          reference: string
          user_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          period_end?: string | null
          plan?: Database["public"]["Enums"]["subscription_plan"]
          reference?: string
          user_id?: string
        }
        Relationships: []
      }
      subscription_plans: {
        Row: {
          commission: number
          featured_slots: number
          features: string[]
          highlight: boolean
          id: Database["public"]["Enums"]["subscription_plan"]
          name: string
          price: number
          product_limit: number | null
          sort_order: number
          tagline: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          commission: number
          featured_slots?: number
          features?: string[]
          highlight?: boolean
          id: Database["public"]["Enums"]["subscription_plan"]
          name: string
          price?: number
          product_limit?: number | null
          sort_order?: number
          tagline?: string | null
          updated_at?: string
        }
        Update: {
          commission?: number
          featured_slots?: number
          features?: string[]
          highlight?: boolean
          id?: Database["public"]["Enums"]["subscription_plan"]
          name?: string
          price?: number
          product_limit?: number | null
          sort_order?: number
          tagline?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      transactions: {
        Row: {
          amount: number
          created_at: string
          description: string | null
          id: string
          order_id: string | null
          seller_id: string
          status: string
          type: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          description?: string | null
          id?: string
          order_id?: string | null
          seller_id: string
          status?: string
          type: string
        }
        Update: {
          amount?: number
          created_at?: string
          description?: string | null
          id?: string
          order_id?: string | null
          seller_id?: string
          status?: string
          type?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      withdrawal_requests: {
        Row: {
          account_details: string | null
          admin_note: string | null
          amount: number
          created_at: string
          id: string
          method: string
          payout_last_error: string | null
          payout_provider: string | null
          payout_status: string
          payout_updated_at: string | null
          seller_id: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_details?: string | null
          admin_note?: string | null
          amount: number
          created_at?: string
          id?: string
          method: string
          payout_last_error?: string | null
          payout_provider?: string | null
          payout_status?: string
          payout_updated_at?: string | null
          seller_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          account_details?: string | null
          admin_note?: string | null
          amount?: number
          created_at?: string
          id?: string
          method?: string
          payout_last_error?: string | null
          payout_provider?: string | null
          payout_status?: string
          payout_updated_at?: string | null
          seller_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      storefront_product_prices: {
        Row: {
          approval_status: string | null
          category: string | null
          created_at: string | null
          description: string | null
          discount: number | null
          id: string | null
          image_url: string | null
          image_urls: string[] | null
          name: string | null
          old_price: number | null
          price: number | null
          price_status: string | null
          product_type: string | null
          promotion_ends_at: string | null
          regular_price: number | null
          seller_id: string | null
          stock: number | null
          subcategory_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "products_subcategory_fk"
            columns: ["subcategory_id", "category"]
            isOneToOne: false
            referencedRelation: "category_subcategories"
            referencedColumns: ["id", "category_name"]
          },
        ]
      }
    }
    Functions: {
      accept_store_staff_invite: { Args: { _token: string }; Returns: Json }
      active_seller_plan: {
        Args: { _user_id: string }
        Returns: Database["public"]["Enums"]["subscription_plan"]
      }
      admin_ordinary_payment_event: {
        Args: {
          _actor: string
          _amount: number
          _evidence_reference: string
          _kind: string
          _note: string
          _order_id: string
          _reference: string
        }
        Returns: string
      }
      admin_ordinary_payment_reviews: {
        Args: { _actor: string; _order_number?: string }
        Returns: Json
      }
      apply_store_credit_to_order: {
        Args: { _order_id: string; _requested_amount?: number }
        Returns: {
          amount_due: number
          applied: number
          balance: number
        }[]
      }
      assert_group_payment_ready: {
        Args: { _customer_id: string; _group_id: string }
        Returns: undefined
      }
      begin_checkout_group_provider_payment: {
        Args: {
          _customer_id: string
          _group_id: string
          _network: string
          _payer: string
        }
        Returns: Json
      }
      buyer_cancel_order: { Args: { _order_id: string }; Returns: string }
      cancel_unsubmitted_moolre_withdrawal: {
        Args: { _admin_note?: string; _withdrawal_id: string }
        Returns: boolean
      }
      claim_checkout_group_otp_attempt: {
        Args: { _customer_id: string; _group_id: string }
        Returns: Json
      }
      claim_referral_code: {
        Args: { _code: string; _source?: string }
        Returns: {
          referred_user_type: string
          referrer_user_id: string
        }[]
      }
      close_staff_pos_shift: {
        Args: { _closing_cash: number; _note?: string; _shift_id: string }
        Returns: Json
      }
      cod_admin_set_minimum_order: {
        Args: { _minimum: number }
        Returns: number
      }
      cod_assert_checkout_eligible: {
        Args: { _checkout_total: number; _customer_id: string; _phone: string }
        Returns: Json
      }
      cod_customer_active_exposure: {
        Args: { _customer_id: string; _phone: string }
        Returns: Json
      }
      cod_my_customer_risk: { Args: Record<PropertyKey, never>; Returns: Json }
      cod_normalize_phone: { Args: { _phone: string }; Returns: string }
      cod_public_minimum_order: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      cod_successful_purchase_count: {
        Args: { _customer_id: string }
        Returns: number
      }
      complete_checkout_group_provider_attempt: {
        Args: { _attempt_token: string; _group_id: string; _outcome: string }
        Returns: Json
      }
      complete_referral_event: {
        Args: {
          _amount: number
          _event_id: string
          _event_type: string
          _order_id: string
        }
        Returns: undefined
      }
      confirm_order_received: {
        Args: { _order_id: string }
        Returns: undefined
      }
      create_grouped_door_cod_checkout: {
        Args: {
          _customer_id: string
          _delivery: Json
          _expected_total: number
          _items: Json
          _request_key: string
        }
        Returns: Json
      }
      create_grouped_pickup_checkout: {
        Args: {
          _customer_id: string
          _delivery_name: string
          _delivery_phone: string
          _expected_total: number
          _quotes: Json
          _request_key: string
        }
        Returns: Json
      }
      create_pos_scanner_session: {
        Args: { _desktop_key: string; _token: string }
        Returns: Json
      }
      create_seller_withdrawal: {
        Args: {
          _amount: number
          _payout_account_id: string
          _seller_id: string
        }
        Returns: string
      }
      create_shop_collection_order: {
        Args: {
          _customer_id: string
          _delivery: Json
          _expected_total: number
          _items: Json
          _request_key: string
        }
        Returns: Json
      }
      create_staff_pos_scanner_session: {
        Args: { _desktop_key: string; _seller_id: string; _token: string }
        Returns: Json
      }
      create_store_staff_invite: {
        Args: { _employee_name: string }
        Returns: Json
      }
      create_subscription_payment_intent: {
        Args: {
          _channel?: string
          _payer?: string
          _plan: Database["public"]["Enums"]["subscription_plan"]
          _provider: string
          _reference: string
          _user_id: string
        }
        Returns: number
      }
      decide_manual_withdrawal: {
        Args: {
          _admin_id: string
          _admin_note?: string
          _decision: string
          _withdrawal_id: string
        }
        Returns: boolean
      }
      dine_in_assign_price_category: {
        Args: { _category: string; _table: string }
        Returns: boolean
      }
      dine_in_bill_enabled: { Args: { _seller: string }; Returns: boolean }
      dine_in_category_base: {
        Args: { _base: number; _product: string; _table: string }
        Returns: number
      }
      dine_in_category_label: { Args: { _table: string }; Returns: string }
      dine_in_category_owner_state: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      dine_in_category_quote: {
        Args: { _choices: string[]; _product: string; _table: string }
        Returns: Json
      }
      dine_in_checkin_available: {
        Args: { _id: string; _token: string }
        Returns: boolean
      }
      dine_in_end_checkin: { Args: { _id: string }; Returns: boolean }
      dine_in_guest_bill: {
        Args: { _secret: string; _slug: string; _token: string }
        Returns: Json
      }
      dine_in_guest_checkin: {
        Args: { _secret: string; _slug: string; _token: string }
        Returns: string
      }
      dine_in_guest_kitchen_state: {
        Args: { _secret: string; _slug: string; _token: string }
        Returns: Json
      }
      dine_in_guest_meal_options: {
        Args: {
          _product: string
          _secret: string
          _slug: string
          _token: string
        }
        Returns: Json
      }
      dine_in_guest_meal_quote: {
        Args: {
          _choices: string[]
          _product: string
          _secret: string
          _slug: string
          _token: string
        }
        Returns: Json
      }
      dine_in_issue_checkin: { Args: { _id: string }; Returns: string }
      dine_in_join_checkin: {
        Args: { _code: string; _secret: string; _slug: string; _token: string }
        Returns: boolean
      }
      dine_in_kitchen_enabled: { Args: { _seller: string }; Returns: boolean }
      dine_in_kitchen_guest: {
        Args: { _secret: string; _slug: string; _token: string }
        Returns: {
          seller_id: string
          table_id: string
          table_label: string
          visit_id: string
        }[]
      }
      dine_in_live_enabled: { Args: { _seller: string }; Returns: boolean }
      dine_in_live_guest_status: {
        Args: { _secret: string; _slug: string; _token: string }
        Returns: Json
      }
      dine_in_live_owner_advance: {
        Args: { _id: string; _next: string }
        Returns: boolean
      }
      dine_in_live_owner_cash_received: {
        Args: { _amount: number; _visit: string }
        Returns: boolean
      }
      dine_in_live_owner_status: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      dine_in_live_request_cash_bill: {
        Args: { _secret: string; _slug: string; _token: string }
        Returns: Json
      }
      dine_in_momo_claim: { Args: { _reference: string }; Returns: boolean }
      dine_in_momo_intent_for_service: {
        Args: { _reference: string }
        Returns: Json
      }
      dine_in_momo_prepare: {
        Args: {
          _expected_fee: number
          _expected_total: number
          _secret: string
          _slug: string
          _token: string
        }
        Returns: Json
      }
      dine_in_momo_quote: {
        Args: { _secret: string; _slug: string; _token: string }
        Returns: Json
      }
      dine_in_momo_record_verified: {
        Args: {
          _account_matches: boolean
          _amount: number
          _currency: string
          _observed_reference: string
          _reference: string
          _status: number
          _transaction_id: string
        }
        Returns: string
      }
      dine_in_owner_advance_ticket: {
        Args: { _id: string; _next: string }
        Returns: boolean
      }
      dine_in_owner_checkins: {
        Args: Record<PropertyKey, never>
        Returns: {
          expires_at: string
          state: string
          table_id: string
        }[]
      }
      dine_in_owner_close_test_bill: {
        Args: { _visit: string }
        Returns: boolean
      }
      dine_in_owner_kitchen: { Args: Record<PropertyKey, never>; Returns: Json }
      dine_in_owner_test_bills: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      dine_in_price_owner: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      dine_in_remove_price_category: { Args: { _id: string }; Returns: boolean }
      dine_in_request_test_bill: {
        Args: { _secret: string; _slug: string; _token: string }
        Returns: Json
      }
      dine_in_resolve_table: {
        Args: { _slug: string; _token: string }
        Returns: {
          area: string
          section: string
          table_label: string
        }[]
      }
      dine_in_rotate_table_code: { Args: { _id: string }; Returns: boolean }
      dine_in_save_price_category: {
        Args: { _id: string; _name: string; _percent: number }
        Returns: string
      }
      dine_in_save_price_override: {
        Args: { _category: string; _price: number; _product: string }
        Returns: boolean
      }
      dine_in_save_services: {
        Args: { _indoor: boolean; _outdoor: boolean }
        Returns: boolean
      }
      dine_in_save_table: {
        Args: {
          _active: boolean
          _area: string
          _id: string
          _label: string
          _section: string
        }
        Returns: string
      }
      dine_in_submit_kitchen_ticket: {
        Args: {
          _items: Json
          _request_id: string
          _secret: string
          _slug: string
          _token: string
        }
        Returns: string
      }
      dine_in_submit_live_order: {
        Args: {
          _items: Json
          _request_id: string
          _secret: string
          _slug: string
          _token: string
        }
        Returns: string
      }
      dine_in_table_prices: {
        Args: { _ids: string[]; _slug: string; _token: string }
        Returns: Json
      }
      dine_in_test_bill_summary: {
        Args: { _seller: string; _visit: string }
        Returns: Json
      }
      door_cod_confirm_cash_collection: {
        Args: { _amount_received: number; _code: string; _order_id: string }
        Returns: Json
      }
      door_cod_hash_code: {
        Args: { _code: string; _salt: string }
        Returns: string
      }
      door_cod_issue_delivery_code: {
        Args: { _confirmed_amount: number; _order_id: string }
        Returns: Json
      }
      finalize_moolre_seller_withdrawal: {
        Args: {
          _moolre_code?: string
          _moolre_message?: string
          _moolre_transaction_id?: string
          _outcome: string
          _txstatus?: number
          _withdrawal_id: string
        }
        Returns: boolean
      }
      finalize_verified_checkout_group: {
        Args: { _group_id: string }
        Returns: Json
      }
      finalize_verified_order_payment: {
        Args: {
          _external_amount: number
          _order_id: string
          _reference: string
        }
        Returns: string
      }
      finalize_verified_subscription_payment: {
        Args: { _amount: number; _provider: string; _reference: string }
        Returns: Json
      }
      get_my_staff_pos_sales: {
        Args: { _page?: number; _seller_id: string }
        Returns: Json
      }
      get_my_staff_pos_shifts: {
        Args: { _page?: number; _seller_id: string }
        Returns: Json
      }
      get_my_staff_stores: { Args: Record<PropertyKey, never>; Returns: Json }
      get_my_store_staff: { Args: Record<PropertyKey, never>; Returns: Json }
      get_or_create_my_referral_code: {
        Args: Record<PropertyKey, never>
        Returns: {
          code: string
          user_type: string
        }[]
      }
      get_public_product_ratings: {
        Args: { _product_ids: string[] }
        Returns: {
          average_rating: number
          product_id: string
          review_count: number
        }[]
      }
      get_seller_follower_count: {
        Args: { _seller_id: string }
        Returns: number
      }
      get_staff_pos_catalog: {
        Args: { _after?: string; _seller_id: string }
        Returns: Json
      }
      get_staff_pos_context: { Args: { _seller_id: string }; Returns: Json }
      get_store_pos_shifts: { Args: { _page?: number }; Returns: Json }
      get_store_staff_performance: {
        Args: { _from: string; _membership_id?: string; _to: string }
        Returns: Json
      }
      get_store_staff_sales_report: {
        Args: {
          _from: string
          _membership_id?: string
          _page?: number
          _to: string
        }
        Returns: Json
      }
      group_payment_allocation_authorized: {
        Args: {
          _amount: number
          _customer_id: string
          _order_id: string
          _reference: string
        }
        Returns: boolean
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_approved_seller: { Args: { _uid: string }; Returns: boolean }
      is_approved_store_owner: {
        Args: { _seller_id: string }
        Returns: boolean
      }
      is_conversation_participant: {
        Args: { conv_id: string }
        Returns: boolean
      }
      is_order_seller: {
        Args: { _order_id: string; _user_id: string }
        Returns: boolean
      }
      is_pickup_member: {
        Args: { _roles?: string[]; _station: string }
        Returns: boolean
      }
      is_pickup_operator: {
        Args: { _roles?: string[]; _station: string }
        Returns: boolean
      }
      manage_store_staff_member: {
        Args: { _action: string; _membership_id: string }
        Returns: Json
      }
      mobile_acknowledge_shop_collection: {
        Args: { _customer_id: string; _order_id: string }
        Returns: boolean
      }
      mobile_auth_rate_hit: {
        Args: { p_bucket: string; p_limit: number; p_seconds: number }
        Returns: boolean
      }
      mobile_claim_recovery: {
        Args: { p_challenge: string; p_hash: string; p_phone: string }
        Returns: string
      }
      mobile_place_shop_collection: {
        Args: {
          _customer_id: string
          _delivery: Json
          _expected_total: number
          _items: Json
          _request_key: string
        }
        Returns: Json
      }
      mobile_verify_phone: {
        Args: {
          p_challenge: string
          p_hash: string
          p_phone: string
          p_user: string
        }
        Returns: string
      }
      my_checkout_group_payment: { Args: { _group_id: string }; Returns: Json }
      my_checkout_group_provider_session: {
        Args: { _group_id: string }
        Returns: Json
      }
      my_checkout_groups: { Args: Record<PropertyKey, never>; Returns: Json }
      open_staff_pos_shift: {
        Args: { _opening_cash: number; _seller_id: string; _shift_id: string }
        Returns: Json
      }
      ordinary_cancelled_reviewable: {
        Args: { _order_id: string }
        Returns: boolean
      }
      ordinary_payment_blocks_mobile: {
        Args: { _user_id: string }
        Returns: boolean
      }
      ordinary_payment_support_closed: {
        Args: { _amount: number; _order_id: string; _reference: string }
        Returns: boolean
      }
      owner_close_ordinary_nonpayment: {
        Args: { _confirmation: string; _evidence_id: string }
        Returns: string
      }
      pickup_accept_invite: { Args: { _token: string }; Returns: Json }
      pickup_admin_decide_station_withdrawal: {
        Args: {
          _decision: string
          _note?: string
          _reference?: string
          _withdrawal_id: string
        }
        Returns: string
      }
      pickup_admin_decide_transport_claim: {
        Args: {
          _decision: string
          _note: string
          _order_id: string
          _reference?: string
        }
        Returns: string
      }
      pickup_admin_release_station_earning: {
        Args: { _order_id: string }
        Returns: string
      }
      pickup_admin_review: {
        Args: { _action: string; _reason?: string; _station_id: string }
        Returns: string
      }
      pickup_admin_set_search_radius: {
        Args: { _radius: number }
        Returns: number
      }
      pickup_answer_transport_quote: {
        Args: {
          _carrier_name?: string
          _carrier_reference?: string
          _decision: string
          _parcel_size?: string
          _quote_id: string
          _transport_fee?: number
        }
        Returns: string
      }
      pickup_assert_instant_pilot: {
        Args: { _customer_id: string; _total: number }
        Returns: undefined
      }
      pickup_begin_provider_payment: {
        Args: {
          _channel: string
          _customer_id: string
          _delivery_name: string
          _delivery_phone: string
          _expected_items: Json
          _expected_total: number
          _payer: string
          _quote_id: string
        }
        Returns: Json
      }
      pickup_cancel_cod_plan: { Args: { _quote_id: string }; Returns: string }
      pickup_cancel_transport_quote: {
        Args: { _quote_id: string }
        Returns: string
      }
      pickup_cancel_unpaid_instant_group: {
        Args: { _group_id: string }
        Returns: Json
      }
      pickup_checkout_snapshot: {
        Args: { _customer_id: string; _quote_id: string }
        Returns: Json
      }
      pickup_claim_payment_request: {
        Args: {
          _channel: string
          _customer_id: string
          _order_id: string
          _payer: string
        }
        Returns: Json
      }
      pickup_claim_provider_otp: {
        Args: { _customer_id: string; _order_id: string }
        Returns: Json
      }
      pickup_close_instant_nonpayment: {
        Args: {
          _amount: number
          _evidence_reference: string
          _reference: string
          _source: string
        }
        Returns: Json
      }
      pickup_close_verified_failed_payment: {
        Args: {
          _amount: number
          _provider_transaction_id: string
          _reference: string
        }
        Returns: Json
      }
      pickup_cod_eligibility: {
        Args: { _phone: string; _quote_id: string }
        Returns: Json
      }
      pickup_cod_plan_projection: { Args: { _plan_id: string }; Returns: Json }
      pickup_cod_policy_workspace: { Args: { _offset?: number }; Returns: Json }
      pickup_collection_check_policy: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      pickup_confirm_collection: {
        Args: { _barcode: string; _code: string; _station_id: string }
        Returns: Json
      }
      pickup_confirm_instant_quote: {
        Args: {
          _address_id: string
          _expected: Json
          _items: Json
          _station_id: string
        }
        Returns: Json
      }
      pickup_confirm_instant_quote_v2: {
        Args: {
          _address_id: string
          _expected: Json
          _items: Json
          _station_id: string
        }
        Returns: Json
      }
      pickup_conversation_can_read: {
        Args: { _conversation_id: string }
        Returns: boolean
      }
      pickup_create_member_invite: {
        Args: { _name: string; _role: string; _station_id: string }
        Returns: Json
      }
      pickup_customer_cod_plan: { Args: { _quote_id: string }; Returns: Json }
      pickup_customer_collection: { Args: { _order_id: string }; Returns: Json }
      pickup_customer_payment_workspace: {
        Args: { _order_id: string }
        Returns: Json
      }
      pickup_decide_partnership: {
        Args: { _action: string; _id: string; _note?: string }
        Returns: string
      }
      pickup_discover_stations: {
        Args: { _region?: string }
        Returns: {
          business_name: string
          collection_services: string[]
          community: string
          district: string
          ghanapost_gps: string
          opening_hours: Json
          operating_days: string[]
          public_address: string
          region: string
          station_code: string
          town: string
        }[]
      }
      pickup_dispatch_parcel: { Args: { _parcel_id: string }; Returns: string }
      pickup_distance_km: {
        Args: { _lat1: number; _lat2: number; _lng1: number; _lng2: number }
        Returns: number
      }
      pickup_group_payment_release: {
        Args: { _customer_id: string; _group_id: string }
        Returns: Json
      }
      pickup_group_reconciliation_reference: {
        Args: { _customer_id: string; _group_id: string }
        Returns: Json
      }
      pickup_instant_cancel_request_status: {
        Args: { _group_id: string }
        Returns: Json
      }
      pickup_instant_carrier_workspace: {
        Args: { _offset?: number }
        Returns: Json
      }
      pickup_instant_cart_key: { Args: { _items: Json }; Returns: Json }
      pickup_instant_payment_ui: { Args: { _group_id?: string }; Returns: Json }
      pickup_instant_pilot_eligible: {
        Args: { _customer_id: string; _total?: number }
        Returns: boolean
      }
      pickup_instant_quote_workspace: {
        Args: { _address_id: string; _product_id: string; _station_id: string }
        Returns: Json
      }
      pickup_instant_quote_workspace_v2: {
        Args: { _address_id: string; _items: Json; _station_id: string }
        Returns: Json
      }
      pickup_is_partner_order: { Args: { _order_id: string }; Returns: boolean }
      pickup_issue_collection_code: {
        Args: { _parcel_id: string }
        Returns: Json
      }
      pickup_issue_verification_token: {
        Args: { _station_id: string }
        Returns: string
      }
      pickup_manage_member: {
        Args: { _action: string; _member_id: string }
        Returns: string
      }
      pickup_marketplace_list: {
        Args: {
          _limit?: number
          _offset?: number
          _query?: string
          _region?: string
        }
        Returns: {
          approved_at: string
          business_name: string
          cod_extra_fee: number
          collection_services: string[]
          community: string
          district: string
          ghanapost_gps: string
          large_parcel_fee: number
          latitude: number
          listing_id: string
          longitude: number
          max_parcel_capacity: number
          medium_parcel_fee: number
          opening_hours: Json
          operating_days: string[]
          public_address: string
          public_description: string
          public_phone: string
          region: string
          return_fee: number
          small_parcel_fee: number
          station_code: string
          station_id: string
          town: string
          version_number: number
        }[]
      }
      pickup_nearby_seller_locations: {
        Args: { _address_id: string; _seller_id: string }
        Returns: Json
      }
      pickup_normalize_location: { Args: { _value: string }; Returns: string }
      pickup_open_conversation: {
        Args: { _station_id: string }
        Returns: string
      }
      pickup_owner_fee_limit: { Args: { _station_id: string }; Returns: number }
      pickup_parcel_workspace: {
        Args: {
          _offset?: number
          _query?: string
          _station_id?: string
          _status?: string
        }
        Returns: Json
      }
      pickup_partnership_identities: {
        Args: { _partnership_ids: string[] }
        Returns: {
          partnership_id: string
          seller_shop_name: string
          station_code: string
          station_name: string
        }[]
      }
      pickup_pause_listing: { Args: { _station_id: string }; Returns: string }
      pickup_payment_recovery: { Args: { _order_id: string }; Returns: Json }
      pickup_prepare_cod_plan: {
        Args: {
          _expected_items: Json
          _expected_mode: string
          _expected_total: number
          _expected_upfront: number
          _phone: string
          _quote_id: string
        }
        Returns: Json
      }
      pickup_prepare_instant_group: {
        Args: {
          _address_id: string
          _delivery_name: string
          _delivery_phone: string
          _expected_total: number
          _request_key: string
          _shops: Json
        }
        Returns: Json
      }
      pickup_prepare_quoted_order: {
        Args: {
          _customer_id: string
          _delivery_name: string
          _delivery_phone: string
          _expected_items: Json
          _expected_total: number
          _quote_id: string
        }
        Returns: Json
      }
      pickup_preview_instant_price: {
        Args: { _address_id: string; _items: Json; _station_id: string }
        Returns: Json
      }
      pickup_preview_instant_price_v2: {
        Args: { _address_id: string; _items: Json; _station_id: string }
        Returns: Json
      }
      pickup_pricing_party: {
        Args: { _seller: string; _station: string }
        Returns: string
      }
      pickup_propose_partnership_rates: {
        Args: {
          _cod_extra_fee?: number
          _expected_offer_id: string
          _large_fee: number
          _medium_fee: number
          _note?: string
          _partnership_id: string
          _return_fee?: number
          _small_fee: number
        }
        Returns: string
      }
      pickup_provider_recovery: { Args: { _order_id: string }; Returns: Json }
      pickup_public_seller_locations: {
        Args: { _product_id?: string; _seller_id: string }
        Returns: Json
      }
      pickup_publish_listing: {
        Args: {
          _cod_extra_fee?: number
          _description?: string
          _large_fee: number
          _medium_fee: number
          _public_phone: string
          _return_fee?: number
          _share_map_pin?: boolean
          _small_fee: number
          _station_id: string
        }
        Returns: string
      }
      pickup_quote_cart: { Args: { _items: Json }; Returns: Json }
      pickup_quote_location_eligible: {
        Args: { _address_id: string; _quote_id: string }
        Returns: boolean
      }
      pickup_quote_options: { Args: { _items: Json }; Returns: Json }
      pickup_receive_parcel: {
        Args: { _barcode: string; _station_id: string }
        Returns: Json
      }
      pickup_record_instant_carrier: {
        Args: {
          _carrier_name: string
          _carrier_reference: string
          _order_id: string
        }
        Returns: string
      }
      pickup_record_provider_result: {
        Args: { _attempt_token: string; _order_id: string; _result: string }
        Returns: string
      }
      pickup_recover_instant_group: {
        Args: { _request_key: string }
        Returns: Json
      }
      pickup_remove_instant_bundle: {
        Args: { _bundle_id: string }
        Returns: boolean
      }
      pickup_request_instant_cancel: {
        Args: { _group_id: string }
        Returns: Json
      }
      pickup_request_partnership: {
        Args: { _note?: string; _station_id: string }
        Returns: string
      }
      pickup_request_priced_partnership: {
        Args: { _listing_id: string; _note?: string; _station_id: string }
        Returns: string
      }
      pickup_request_station_withdrawal: {
        Args: {
          _account_name: string
          _account_number: string
          _amount: number
          _network: string
          _request_key: string
          _station_id: string
        }
        Returns: string
      }
      pickup_request_transport_quote: {
        Args: { _items: Json; _station_id: string }
        Returns: string
      }
      pickup_respond_to_offer: {
        Args: { _decision: string; _offer_id: string }
        Returns: string
      }
      pickup_review_grouped_instant_quotes: {
        Args: { _address_id: string; _shops: Json }
        Returns: Json
      }
      pickup_review_quote_checkout: {
        Args: { _quote_id: string }
        Returns: Json
      }
      pickup_save_application: {
        Args: { _data: Json; _station_id: string }
        Returns: string
      }
      pickup_save_instant_bundle: {
        Args: { _items: Json; _parcel_size: string }
        Returns: string
      }
      pickup_save_instant_product_size: {
        Args: { _parcel_size: string; _product_id: string }
        Returns: boolean
      }
      pickup_save_instant_rates: {
        Args: {
          _enabled: boolean
          _large_fee: number
          _medium_fee: number
          _partnership_id: string
          _small_fee: number
        }
        Returns: boolean
      }
      pickup_search_radius: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      pickup_seller_order_context: {
        Args: { _order_id: string }
        Returns: Json
      }
      pickup_seller_release_eligible: {
        Args: { _item_id: string }
        Returns: boolean
      }
      pickup_send_message: {
        Args: {
          _body: string
          _client_message_id: string
          _conversation_id: string
        }
        Returns: string
      }
      pickup_server_prepare_instant_group: {
        Args: {
          _address_id: string
          _customer_id: string
          _delivery_name: string
          _delivery_phone: string
          _expected_total: number
          _request_key: string
          _shops: Json
        }
        Returns: Json
      }
      pickup_set_cod_policy: {
        Args: { _maximum_total: number; _mode: string; _partnership_id: string }
        Returns: undefined
      }
      pickup_set_conversation_closed: {
        Args: { _closed: boolean; _conversation_id: string }
        Returns: undefined
      }
      pickup_set_marketplace_fee_limit: {
        Args: { _max_fee: number }
        Returns: undefined
      }
      pickup_station_earning_eligible: {
        Args: { _order_id: string }
        Returns: boolean
      }
      pickup_station_wallet_workspace: {
        Args: { _offset?: number; _station_id: string }
        Returns: Json
      }
      pickup_station_withdrawal_totals: {
        Args: { _station_id: string }
        Returns: Json
      }
      pickup_station_withdrawal_workspace: {
        Args: { _offset?: number; _station_id: string }
        Returns: Json
      }
      pickup_submit_application: {
        Args: { _station_id: string }
        Returns: undefined
      }
      pickup_submit_transport_claim: {
        Args: {
          _account_name: string
          _account_number: string
          _actual_amount: number
          _evidence_note: string
          _network: string
          _order_id: string
          _receipt_reference: string
        }
        Returns: string
      }
      pickup_transport_claim_status: {
        Args: { _order_id: string }
        Returns: string
      }
      pickup_transport_quote_workspace: {
        Args: { _offset?: number; _side?: string }
        Returns: Json
      }
      pickup_transport_reimbursement_eligible: {
        Args: { _order_id: string }
        Returns: boolean
      }
      pickup_transport_settlement_workspace: {
        Args: { _offset?: number; _station_id?: string }
        Returns: Json
      }
      pickup_update_settings: { Args: { _data: Json }; Returns: undefined }
      pickup_validate_partnership_rates: {
        Args: {
          _cod: number
          _large: number
          _medium: number
          _return: number
          _small: number
          _station: string
        }
        Returns: undefined
      }
      pickup_verify_public_station: { Args: { _token: string }; Returns: Json }
      pos_guest_scanner_action: {
        Args: {
          _action: string
          _barcode?: string
          _device_key: string
          _pin?: string
          _scan_id?: string
          _token: string
        }
        Returns: Json
      }
      pos_guest_scanner_action_internal: {
        Args: {
          _action: string
          _barcode?: string
          _device_key: string
          _pin?: string
          _scan_id?: string
          _token: string
        }
        Returns: Json
      }
      pos_scanner_action: {
        Args: {
          _action: string
          _barcode?: string
          _device_key: string
          _message?: string
          _ok?: boolean
          _pin?: string
          _scan_id?: string
          _token: string
        }
        Returns: Json
      }
      pos_scanner_membership_current: {
        Args: {
          _access_version: string
          _employee_id?: string
          _membership_id: string
          _seller_id: string
        }
        Returns: boolean
      }
      public_food_sellers: {
        Args: Record<PropertyKey, never>
        Returns: {
          accepting_orders: boolean
          banner_url: string
          bio: string
          business_category: string
          closes_at: string
          days_open: string[]
          default_preparation_minutes: number
          is_open_now: boolean
          location: string
          logo_url: string
          opens_at: string
          product_count: number
          scheduled_orders_enabled: boolean
          shop_name: string
          slug: string
          user_id: string
          verification_status: string
          whatsapp_number: string
        }[]
      }
      public_seller_badge: {
        Args: { _seller_id: string }
        Returns: {
          logo_url: string
          shop_name: string
          slug: string
          verified: boolean
        }[]
      }
      public_store: {
        Args: { _slug: string }
        Returns: {
          banner_url: string
          bio: string
          business_category: string
          created_at: string
          location: string
          logo_url: string
          product_count: number
          shop_name: string
          slug: string
          status: string
          user_id: string
          verification_status: string
          whatsapp_number: string
        }[]
      }
      public_stores: {
        Args: Record<PropertyKey, never>
        Returns: {
          banner_url: string
          business_category: string
          location: string
          logo_url: string
          product_count: number
          shop_name: string
          slug: string
          verification_status: string
        }[]
      }
      public_vouchers: {
        Args: Record<PropertyKey, never>
        Returns: {
          code: string
          discount_type: string
          expires_at: string
          min_spend: number
          shop_name: string
          value: number
        }[]
      }
      quote_food_customization: {
        Args: { _choice_ids?: string[]; _product_id: string }
        Returns: Json
      }
      record_group_payment_review: {
        Args: {
          _amount: number
          _group_id: string
          _reason: string
          _reference: string
          _transaction_id: string
        }
        Returns: undefined
      }
      record_pos_sale: {
        Args: {
          _customer_name?: string
          _customer_phone?: string
          _discount?: number
          _items: Json
          _payment_method: string
        }
        Returns: string
      }
      record_signup_referral: {
        Args: { _code: string; _referred_user_id: string; _source?: string }
        Returns: undefined
      }
      record_staff_pos_sale: {
        Args: {
          _customer_name?: string
          _customer_phone?: string
          _items: Json
          _payment_method: string
          _request_id: string
          _seller_id: string
        }
        Returns: Json
      }
      record_staff_shift_sale: {
        Args: {
          _items: Json
          _payment_method: string
          _request_id: string
          _seller_id: string
          _shift_id: string
        }
        Returns: Json
      }
      record_staff_shift_sale_checked: {
        Args: {
          _items: Json
          _payment_method: string
          _request_id: string
          _seller_id: string
          _shift_id: string
        }
        Returns: Json
      }
      record_verified_checkout_group_payment: {
        Args: {
          _currency: string
          _provider_transaction_id: string
          _reference: string
          _verified_amount: number
        }
        Returns: Json
      }
      recover_staff_pos_sale: {
        Args: { _request_id: string; _seller_id: string }
        Returns: Json
      }
      referral_program_is_enabled: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      release_seller_escrow: { Args: { _seller_id: string }; Returns: number }
      release_seller_escrow_internal: {
        Args: { _order_id?: string; _seller_id: string }
        Returns: number
      }
      reserve_checkout_group_payment: {
        Args: { _channel: string; _customer_id: string; _group_id: string }
        Returns: Json
      }
      restaurant_assignment_admin_find: {
        Args: { _search: string }
        Returns: Json
      }
      restaurant_assignment_admin_set: {
        Args: {
          _days: number
          _plan: string
          _revoke: boolean
          _seller: string
          _version: string
        }
        Returns: Json
      }
      restaurant_assignment_feature: {
        Args: { _feature: string; _seller: string }
        Returns: boolean
      }
      restaurant_assignment_seller_status: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      restaurant_assignment_status: { Args: { _seller: string }; Returns: Json }
      restaurant_plan_admin_list: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      restaurant_plan_admin_save: {
        Args: {
          _branches: number
          _features: Json
          _id: string
          _monthly: number
          _name: string
          _preview: boolean
          _sms: number
          _staff: number
          _tables: number
          _trial: number
          _version: string
          _yearly: number
        }
        Returns: Json
      }
      restaurant_plan_is_admin: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      restaurant_plan_seller_preview: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      review_staff_pos_shift: {
        Args: { _note?: string; _shift_id: string }
        Returns: Json
      }
      shop_confirm_collection: {
        Args: {
          _amount_received: number
          _code: string
          _order_id: string
          _payment_channel: string
        }
        Returns: Json
      }
      shop_issue_collection_code: {
        Args: { _confirmed_amount: number; _order_id: string }
        Returns: Json
      }
      slugify: { Args: { _txt: string }; Returns: string }
      staff_pos_receipt: {
        Args: {
          _sale: Omit<
            Database["public"]["Tables"]["pos_sales"]["Row"],
            Database["public"]["Tables"]["pos_sales"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      staff_shift_summary: { Args: { _shift_id: string }; Returns: Json }
      staff_shift_totals: {
        Args: { _shift_id: string }
        Returns: {
          card_total: number
          cash_total: number
          momo_total: number
          transaction_count: number
        }[]
      }
      store_pos_access_allowed: {
        Args: { _seller_id: string }
        Returns: boolean
      }
      unique_shop_slug: {
        Args: { _name: string; _user_id: string }
        Returns: string
      }
      validate_food_collection_checkout: {
        Args: { _scheduled_for?: string; _seller_id: string }
        Returns: Json
      }
    }
    Enums: {
      app_role: "admin" | "user" | "seller"
      subscription_plan: "free" | "starter" | "premium"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "user", "seller"],
      subscription_plan: ["free", "starter", "premium"],
    },
  },
} as const
