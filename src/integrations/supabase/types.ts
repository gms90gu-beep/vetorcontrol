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
      agents: {
        Row: {
          created_at: string | null
          id: string
          municipality: string | null
          name: string
          phone: string | null
          photo_url: string | null
          profile_id: string | null
          registration_id: string | null
          status: string | null
          team: string | null
          updated_at: string | null
          work_status: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          municipality?: string | null
          name: string
          phone?: string | null
          photo_url?: string | null
          profile_id?: string | null
          registration_id?: string | null
          status?: string | null
          team?: string | null
          updated_at?: string | null
          work_status?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          municipality?: string | null
          name?: string
          phone?: string | null
          photo_url?: string | null
          profile_id?: string | null
          registration_id?: string | null
          status?: string | null
          team?: string | null
          updated_at?: string | null
          work_status?: string | null
        }
        Relationships: []
      }
      areas: {
        Row: {
          code: string | null
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          code?: string | null
          id?: string
          name: string
        }
        Update: {
          code?: string | null
          id?: string
          name?: string
        }
        Relationships: []
      }
      audit_log: {
        Row: {
          action: string
          actor_email: string | null
          actor_id: string | null
          created_at: string
          entity: string
          id: string
          ip_address: string | null
          metadata: Json | null
          target_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_email?: string | null
          actor_id?: string | null
          created_at?: string
          entity?: string
          id?: string
          ip_address?: string | null
          metadata?: Json | null
          target_id?: string | null
        }
        Update: {
          action?: string
          actor_email?: string | null
          actor_id?: string | null
          created_at?: string
          entity?: string
          id?: string
          ip_address?: string | null
          metadata?: Json | null
          target_id?: string | null
        }
        Relationships: []
      }
      block_progress: {
        Row: {
          agent_id: string
          block_number: string
          closed_properties: number
          completed_at: string | null
          completion_percentage: number
          created_at: string
          cycle_id: string
          id: string
          last_operational_date: string | null
          last_sync: string | null
          last_visit_at: string | null
          negative_focus: number
          pe_properties: number
          pending_properties: number
          positive_focus: number
          recovered_properties: number
          started_at: string | null
          status: string
          tb_properties: number
          total_properties: number
          updated_at: string
          visited_properties: number
        }
        ComputedFields: never
        Insert: {
          agent_id: string
          block_number: string
          closed_properties?: number
          completed_at?: string | null
          completion_percentage?: number
          created_at?: string
          cycle_id: string
          id?: string
          last_operational_date?: string | null
          last_sync?: string | null
          last_visit_at?: string | null
          negative_focus?: number
          pe_properties?: number
          pending_properties?: number
          positive_focus?: number
          recovered_properties?: number
          started_at?: string | null
          status?: string
          tb_properties?: number
          total_properties?: number
          updated_at?: string
          visited_properties?: number
        }
        Update: {
          agent_id?: string
          block_number?: string
          closed_properties?: number
          completed_at?: string | null
          completion_percentage?: number
          created_at?: string
          cycle_id?: string
          id?: string
          last_operational_date?: string | null
          last_sync?: string | null
          last_visit_at?: string | null
          negative_focus?: number
          pe_properties?: number
          pending_properties?: number
          positive_focus?: number
          recovered_properties?: number
          started_at?: string | null
          status?: string
          tb_properties?: number
          total_properties?: number
          updated_at?: string
          visited_properties?: number
        }
        Relationships: [
          {
            foreignKeyName: "block_progress_cycle_id_fkey"
            columns: ["cycle_id"]
            isOneToOne: false
            referencedRelation: "cycle_coverage_summary"
            referencedColumns: ["cycle_id"]
          },
          {
            foreignKeyName: "block_progress_cycle_id_fkey"
            columns: ["cycle_id"]
            isOneToOne: false
            referencedRelation: "cycles"
            referencedColumns: ["id"]
          },
        ]
      }
      blocks: {
        Row: {
          address: string | null
          city: string | null
          current_street: string | null
          current_street_confirmed_at: string | null
          current_street_confirmed_by: string | null
          id: string
          latitude: number | null
          locality: string | null
          location_source: string | null
          longitude: number | null
          neighborhood: string | null
          number: string
          status: Database["public"]["Enums"]["block_status"]
          subarea_id: string
          total_properties: number | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          city?: string | null
          current_street?: string | null
          current_street_confirmed_at?: string | null
          current_street_confirmed_by?: string | null
          id?: string
          latitude?: number | null
          locality?: string | null
          location_source?: string | null
          longitude?: number | null
          neighborhood?: string | null
          number: string
          status?: Database["public"]["Enums"]["block_status"]
          subarea_id: string
          total_properties?: number | null
        }
        Update: {
          address?: string | null
          city?: string | null
          current_street?: string | null
          current_street_confirmed_at?: string | null
          current_street_confirmed_by?: string | null
          id?: string
          latitude?: number | null
          locality?: string | null
          location_source?: string | null
          longitude?: number | null
          neighborhood?: string | null
          number?: string
          status?: Database["public"]["Enums"]["block_status"]
          subarea_id?: string
          total_properties?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "blocks_subarea_id_fkey"
            columns: ["subarea_id"]
            isOneToOne: false
            referencedRelation: "subareas"
            referencedColumns: ["id"]
          },
        ]
      }
      boletins_rg: {
        Row: {
          agent_id: string
          agent_name: string | null
          agent_registration: string | null
          block_id: string
          block_number: string | null
          category_1: string | null
          category_2: string | null
          created_at: string
          district: string | null
          finalized_at: string | null
          id: string
          inspector: string | null
          inspector_general: string | null
          locality: string | null
          municipality: string | null
          sequence: string | null
          side: string | null
          subdistrict: string | null
          sublocality: string | null
          team_lead: string | null
          uf: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          agent_id: string
          agent_name?: string | null
          agent_registration?: string | null
          block_id: string
          block_number?: string | null
          category_1?: string | null
          category_2?: string | null
          created_at?: string
          district?: string | null
          finalized_at?: string | null
          id?: string
          inspector?: string | null
          inspector_general?: string | null
          locality?: string | null
          municipality?: string | null
          sequence?: string | null
          side?: string | null
          subdistrict?: string | null
          sublocality?: string | null
          team_lead?: string | null
          uf?: string | null
          updated_at?: string
        }
        Update: {
          agent_id?: string
          agent_name?: string | null
          agent_registration?: string | null
          block_id?: string
          block_number?: string | null
          category_1?: string | null
          category_2?: string | null
          created_at?: string
          district?: string | null
          finalized_at?: string | null
          id?: string
          inspector?: string | null
          inspector_general?: string | null
          locality?: string | null
          municipality?: string | null
          sequence?: string | null
          side?: string | null
          subdistrict?: string | null
          sublocality?: string | null
          team_lead?: string | null
          uf?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "boletins_rg_block_id_fkey"
            columns: ["block_id"]
            isOneToOne: false
            referencedRelation: "blocks"
            referencedColumns: ["id"]
          },
        ]
      }
      cycles: {
        Row: {
          created_at: string
          end_date: string
          id: string
          name: string
          number: number | null
          start_date: string
          status: Database["public"]["Enums"]["cycle_status"]
          updated_at: string | null
          year: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          end_date: string
          id?: string
          name: string
          number?: number | null
          start_date: string
          status?: Database["public"]["Enums"]["cycle_status"]
          updated_at?: string | null
          year?: number | null
        }
        Update: {
          created_at?: string
          end_date?: string
          id?: string
          name?: string
          number?: number | null
          start_date?: string
          status?: Database["public"]["Enums"]["cycle_status"]
          updated_at?: string | null
          year?: number | null
        }
        Relationships: []
      }
      daily_work_records: {
        Row: {
          agent_id: string
          blocks_completed: number | null
          blocks_worked: number | null
          cargas_collected: number
          created_at: string
          cycle_id: string
          data_integrity_log: Json | null
          deposits_a1: number | null
          deposits_a2: number | null
          deposits_b: number | null
          deposits_by_type: NonNullable<Json>
          deposits_c: number | null
          deposits_d1: number | null
          deposits_d2: number | null
          deposits_e: number | null
          deposits_eliminated: number | null
          deposits_existing: number | null
          deposits_inspected: number | null
          deposits_treated: number | null
          end_time: string | null
          epi_week: number | null
          epi_year: number | null
          foci_by_type: NonNullable<Json>
          id: string
          is_retroactive: boolean
          larvae_collected: number
          larvicide_amount: number | null
          larvicide_unit: string | null
          legacy_agent_id: string
          pending_visits: number | null
          positive_foci: number | null
          properties_closed: number | null
          properties_positive: number
          properties_recovered: number | null
          properties_refused: number | null
          properties_worked: number | null
          retroactive_reason: string | null
          samples_collected: number | null
          samples_total: number
          start_time: string
          status: string
          strategic_points_worked: number
          tubitos_collected: number | null
          tubitos_properties: number
          tubitos_used: number
          updated_at: string
          week_id: string | null
          work_date: string
        }
        ComputedFields: never
        Insert: {
          agent_id: string
          blocks_completed?: number | null
          blocks_worked?: number | null
          cargas_collected?: number
          created_at?: string
          cycle_id: string
          data_integrity_log?: Json | null
          deposits_a1?: number | null
          deposits_a2?: number | null
          deposits_b?: number | null
          deposits_by_type?: NonNullable<Json>
          deposits_c?: number | null
          deposits_d1?: number | null
          deposits_d2?: number | null
          deposits_e?: number | null
          deposits_eliminated?: number | null
          deposits_existing?: number | null
          deposits_inspected?: number | null
          deposits_treated?: number | null
          end_time?: string | null
          epi_week?: number | null
          epi_year?: number | null
          foci_by_type?: NonNullable<Json>
          id?: string
          is_retroactive?: boolean
          larvae_collected?: number
          larvicide_amount?: number | null
          larvicide_unit?: string | null
          legacy_agent_id: string
          pending_visits?: number | null
          positive_foci?: number | null
          properties_closed?: number | null
          properties_positive?: number
          properties_recovered?: number | null
          properties_refused?: number | null
          properties_worked?: number | null
          retroactive_reason?: string | null
          samples_collected?: number | null
          samples_total?: number
          start_time?: string
          status: string
          strategic_points_worked?: number
          tubitos_collected?: number | null
          tubitos_properties?: number
          tubitos_used?: number
          updated_at?: string
          week_id?: string | null
          work_date?: string
        }
        Update: {
          agent_id?: string
          blocks_completed?: number | null
          blocks_worked?: number | null
          cargas_collected?: number
          created_at?: string
          cycle_id?: string
          data_integrity_log?: Json | null
          deposits_a1?: number | null
          deposits_a2?: number | null
          deposits_b?: number | null
          deposits_by_type?: NonNullable<Json>
          deposits_c?: number | null
          deposits_d1?: number | null
          deposits_d2?: number | null
          deposits_e?: number | null
          deposits_eliminated?: number | null
          deposits_existing?: number | null
          deposits_inspected?: number | null
          deposits_treated?: number | null
          end_time?: string | null
          epi_week?: number | null
          epi_year?: number | null
          foci_by_type?: NonNullable<Json>
          id?: string
          is_retroactive?: boolean
          larvae_collected?: number
          larvicide_amount?: number | null
          larvicide_unit?: string | null
          legacy_agent_id?: string
          pending_visits?: number | null
          positive_foci?: number | null
          properties_closed?: number | null
          properties_positive?: number
          properties_recovered?: number | null
          properties_refused?: number | null
          properties_worked?: number | null
          retroactive_reason?: string | null
          samples_collected?: number | null
          samples_total?: number
          start_time?: string
          status?: string
          strategic_points_worked?: number
          tubitos_collected?: number | null
          tubitos_properties?: number
          tubitos_used?: number
          updated_at?: string
          week_id?: string | null
          work_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "daily_work_records_agent_id_profile_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_work_records_cycle_id_fkey"
            columns: ["cycle_id"]
            isOneToOne: false
            referencedRelation: "cycle_coverage_summary"
            referencedColumns: ["cycle_id"]
          },
          {
            foreignKeyName: "daily_work_records_cycle_id_fkey"
            columns: ["cycle_id"]
            isOneToOne: false
            referencedRelation: "cycles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_work_records_week_id_fkey"
            columns: ["week_id"]
            isOneToOne: false
            referencedRelation: "weeks"
            referencedColumns: ["id"]
          },
        ]
      }
      data_audit_snapshots: {
        Row: {
          actions_count: number
          alerts_count: number
          created_at: string
          id: string
          module_scores: NonNullable<Json>
          report: NonNullable<Json>
          score: number
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          actions_count?: number
          alerts_count?: number
          created_at?: string
          id?: string
          module_scores?: NonNullable<Json>
          report?: NonNullable<Json>
          score: number
          user_id?: string | null
        }
        Update: {
          actions_count?: number
          alerts_count?: number
          created_at?: string
          id?: string
          module_scores?: NonNullable<Json>
          report?: NonNullable<Json>
          score?: number
          user_id?: string | null
        }
        Relationships: []
      }
      field_work_records: {
        Row: {
          created_at: string
          data: NonNullable<Json>
          id: string
          notes: string | null
          property_id: string | null
          status: string
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          data?: NonNullable<Json>
          id?: string
          notes?: string | null
          property_id?: string | null
          status?: string
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          data?: NonNullable<Json>
          id?: string
          notes?: string | null
          property_id?: string | null
          status?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      field_work_sessions: {
        Row: {
          block_id: string | null
          block_number: string
          created_at: string
          cycle_id: string | null
          id: string
          is_retroactive: boolean
          property_count: number
          retroactive_reason: string | null
          session_date: string
          started_at: string | null
          status: string
          street_name: string
          updated_at: string
          user_id: string
          week_id: string | null
        }
        ComputedFields: never
        Insert: {
          block_id?: string | null
          block_number: string
          created_at?: string
          cycle_id?: string | null
          id?: string
          is_retroactive?: boolean
          property_count: number
          retroactive_reason?: string | null
          session_date?: string
          started_at?: string | null
          status?: string
          street_name: string
          updated_at?: string
          user_id: string
          week_id?: string | null
        }
        Update: {
          block_id?: string | null
          block_number?: string
          created_at?: string
          cycle_id?: string | null
          id?: string
          is_retroactive?: boolean
          property_count?: number
          retroactive_reason?: string | null
          session_date?: string
          started_at?: string | null
          status?: string
          street_name?: string
          updated_at?: string
          user_id?: string
          week_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "field_work_sessions_block_id_fkey"
            columns: ["block_id"]
            isOneToOne: false
            referencedRelation: "blocks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "field_work_sessions_cycle_id_fkey"
            columns: ["cycle_id"]
            isOneToOne: false
            referencedRelation: "cycle_coverage_summary"
            referencedColumns: ["cycle_id"]
          },
          {
            foreignKeyName: "field_work_sessions_cycle_id_fkey"
            columns: ["cycle_id"]
            isOneToOne: false
            referencedRelation: "cycles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "field_work_sessions_week_id_fkey"
            columns: ["week_id"]
            isOneToOne: false
            referencedRelation: "weeks"
            referencedColumns: ["id"]
          },
        ]
      }
      focus_deposit_selection_history: {
        Row: {
          actor_id: string
          deposit_ids: string[]
          id: string
          reason: string
          recorded_at: string
          visit_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          deposit_ids: string[]
          id?: string
          reason: string
          recorded_at?: string
          visit_id: string
        }
        Update: {
          actor_id?: string
          deposit_ids?: string[]
          id?: string
          reason?: string
          recorded_at?: string
          visit_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "focus_deposit_selection_history_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "focus_deposit_selection_history_visit_id_fkey"
            columns: ["visit_id"]
            isOneToOne: true
            referencedRelation: "visits"
            referencedColumns: ["id"]
          },
        ]
      }
      focus_result_history: {
        Row: {
          actor_id: string
          analysis_date: string
          id: string
          laboratory_reference: string
          positive_deposit_ids: string[]
          previous_status: string | null
          reason: string
          recorded_at: string
          request_id: string
          result_status: string
          version: number
          visit_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          analysis_date: string
          id?: string
          laboratory_reference: string
          positive_deposit_ids?: string[]
          previous_status?: string | null
          reason: string
          recorded_at?: string
          request_id: string
          result_status: string
          version: number
          visit_id: string
        }
        Update: {
          actor_id?: string
          analysis_date?: string
          id?: string
          laboratory_reference?: string
          positive_deposit_ids?: string[]
          previous_status?: string | null
          reason?: string
          recorded_at?: string
          request_id?: string
          result_status?: string
          version?: number
          visit_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "focus_result_history_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "focus_result_history_visit_id_fkey"
            columns: ["visit_id"]
            isOneToOne: false
            referencedRelation: "visits"
            referencedColumns: ["id"]
          },
        ]
      }
      localities: {
        Row: {
          area_id: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          area_id: string
          id?: string
          name: string
        }
        Update: {
          area_id?: string
          id?: string
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "localities_area_id_fkey"
            columns: ["area_id"]
            isOneToOne: false
            referencedRelation: "areas"
            referencedColumns: ["id"]
          },
        ]
      }
      pending_records: {
        Row: {
          created_at: string
          data: NonNullable<Json>
          entity_id: string
          entity_type: string
          id: string
          reason: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          data?: NonNullable<Json>
          entity_id: string
          entity_type: string
          id?: string
          reason: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          data?: NonNullable<Json>
          entity_id?: string
          entity_type?: string
          id?: string
          reason?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          avatar_url: string | null
          city: string | null
          coordinator_id: string | null
          created_at: string
          email: string | null
          full_name: string | null
          id: string
          is_active: boolean | null
          registration_number: string | null
          role: Database["public"]["Enums"]["user_role_type"]
          supervisor_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          city?: string | null
          coordinator_id?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          id: string
          is_active?: boolean | null
          registration_number?: string | null
          role?: Database["public"]["Enums"]["user_role_type"]
          supervisor_id?: string | null
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          city?: string | null
          coordinator_id?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
          is_active?: boolean | null
          registration_number?: string | null
          role?: Database["public"]["Enums"]["user_role_type"]
          supervisor_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_coordinator_id_fkey"
            columns: ["coordinator_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_supervisor_id_fkey"
            columns: ["supervisor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      properties: {
        Row: {
          block_id: string | null
          block_number: string | null
          boletim_id: string | null
          complement: string | null
          container_count: number | null
          created_at: string
          geocoded_at: string | null
          geocoded_by: string | null
          had_previous_focus: boolean | null
          id: string
          inhabitants: number | null
          is_abandoned: boolean | null
          is_block_end: boolean | null
          is_frequently_closed: boolean | null
          latitude: number | null
          longitude: number | null
          neighborhood: string | null
          number: string
          observations: string | null
          reference: string | null
          sequence: number | null
          side: string | null
          status: Database["public"]["Enums"]["property_status"] | null
          street_id: string | null
          street_name: string | null
          type: Database["public"]["Enums"]["property_type"]
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          block_id?: string | null
          block_number?: string | null
          boletim_id?: string | null
          complement?: string | null
          container_count?: number | null
          created_at?: string
          geocoded_at?: string | null
          geocoded_by?: string | null
          had_previous_focus?: boolean | null
          id?: string
          inhabitants?: number | null
          is_abandoned?: boolean | null
          is_block_end?: boolean | null
          is_frequently_closed?: boolean | null
          latitude?: number | null
          longitude?: number | null
          neighborhood?: string | null
          number: string
          observations?: string | null
          reference?: string | null
          sequence?: number | null
          side?: string | null
          status?: Database["public"]["Enums"]["property_status"] | null
          street_id?: string | null
          street_name?: string | null
          type?: Database["public"]["Enums"]["property_type"]
          user_id?: string | null
        }
        Update: {
          block_id?: string | null
          block_number?: string | null
          boletim_id?: string | null
          complement?: string | null
          container_count?: number | null
          created_at?: string
          geocoded_at?: string | null
          geocoded_by?: string | null
          had_previous_focus?: boolean | null
          id?: string
          inhabitants?: number | null
          is_abandoned?: boolean | null
          is_block_end?: boolean | null
          is_frequently_closed?: boolean | null
          latitude?: number | null
          longitude?: number | null
          neighborhood?: string | null
          number?: string
          observations?: string | null
          reference?: string | null
          sequence?: number | null
          side?: string | null
          status?: Database["public"]["Enums"]["property_status"] | null
          street_id?: string | null
          street_name?: string | null
          type?: Database["public"]["Enums"]["property_type"]
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "properties_block_id_fkey"
            columns: ["block_id"]
            isOneToOne: false
            referencedRelation: "blocks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "properties_boletim_id_fkey"
            columns: ["boletim_id"]
            isOneToOne: false
            referencedRelation: "boletins_rg"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "properties_geocoded_by_fkey"
            columns: ["geocoded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "properties_street_id_fkey"
            columns: ["street_id"]
            isOneToOne: false
            referencedRelation: "streets"
            referencedColumns: ["id"]
          },
        ]
      }
      property_pendencies: {
        Row: {
          agent_id: string
          attempt_count: number
          created_at: string
          current_status: Database["public"]["Enums"]["recovery_result"]
          cycle_id: string | null
          id: string
          last_attempt_at: string | null
          property_id: string
          reason: string | null
          resolved_at: string | null
          resolved_status: Database["public"]["Enums"]["recovery_result"] | null
          updated_at: string
          week_id: string | null
        }
        ComputedFields: never
        Insert: {
          agent_id: string
          attempt_count?: number
          created_at?: string
          current_status: Database["public"]["Enums"]["recovery_result"]
          cycle_id?: string | null
          id?: string
          last_attempt_at?: string | null
          property_id: string
          reason?: string | null
          resolved_at?: string | null
          resolved_status?:
            | Database["public"]["Enums"]["recovery_result"]
            | null
          updated_at?: string
          week_id?: string | null
        }
        Update: {
          agent_id?: string
          attempt_count?: number
          created_at?: string
          current_status?: Database["public"]["Enums"]["recovery_result"]
          cycle_id?: string | null
          id?: string
          last_attempt_at?: string | null
          property_id?: string
          reason?: string | null
          resolved_at?: string | null
          resolved_status?:
            | Database["public"]["Enums"]["recovery_result"]
            | null
          updated_at?: string
          week_id?: string | null
        }
        Relationships: []
      }
      property_recovery_attempts: {
        Row: {
          agent_id: string
          attempt_number: number
          attempted_at: string
          created_at: string
          cycle_id: string | null
          id: string
          latitude: number | null
          longitude: number | null
          notes: string | null
          property_id: string
          result: Database["public"]["Enums"]["recovery_result"]
          visit_id: string | null
          week_id: string | null
        }
        ComputedFields: never
        Insert: {
          agent_id: string
          attempt_number?: number
          attempted_at?: string
          created_at?: string
          cycle_id?: string | null
          id?: string
          latitude?: number | null
          longitude?: number | null
          notes?: string | null
          property_id: string
          result: Database["public"]["Enums"]["recovery_result"]
          visit_id?: string | null
          week_id?: string | null
        }
        Update: {
          agent_id?: string
          attempt_number?: number
          attempted_at?: string
          created_at?: string
          cycle_id?: string | null
          id?: string
          latitude?: number | null
          longitude?: number | null
          notes?: string | null
          property_id?: string
          result?: Database["public"]["Enums"]["recovery_result"]
          visit_id?: string | null
          week_id?: string | null
        }
        Relationships: []
      }
      rg_ocr_imports: {
        Row: {
          block_number: string | null
          created_at: string
          id: string
          image_url: string
          processed_data: Json | null
          raw_ocr_data: Json | null
          status: string | null
          street_name: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          block_number?: string | null
          created_at?: string
          id?: string
          image_url: string
          processed_data?: Json | null
          raw_ocr_data?: Json | null
          status?: string | null
          street_name?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          block_number?: string | null
          created_at?: string
          id?: string
          image_url?: string
          processed_data?: Json | null
          raw_ocr_data?: Json | null
          status?: string | null
          street_name?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      rg_pdf_exports: {
        Row: {
          created_at: string | null
          filter_type: string
          filter_value: string | null
          id: string
          metadata: Json | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          filter_type: string
          filter_value?: string | null
          id?: string
          metadata?: Json | null
          user_id?: string | null
        }
        Update: {
          created_at?: string | null
          filter_type?: string
          filter_value?: string | null
          id?: string
          metadata?: Json | null
          user_id?: string | null
        }
        Relationships: []
      }
      rg_records: {
        Row: {
          created_at: string
          data: NonNullable<Json>
          description: string | null
          id: string
          status: string
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          data?: NonNullable<Json>
          description?: string | null
          id?: string
          status?: string
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          data?: NonNullable<Json>
          description?: string | null
          id?: string
          status?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      rg_uploads: {
        Row: {
          agent_id: string | null
          created_at: string | null
          extracted_data: Json | null
          id: string
          image_url: string
          status: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          agent_id?: string | null
          created_at?: string | null
          extracted_data?: Json | null
          id?: string
          image_url: string
          status?: string | null
          updated_at?: string | null
        }
        Update: {
          agent_id?: string | null
          created_at?: string | null
          extracted_data?: Json | null
          id?: string
          image_url?: string
          status?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      signed_bulletin_archive: {
        Row: {
          agent_name_snapshot: string
          agent_profile_id: string
          created_at: string
          cycle_id: string
          document_sha256: string | null
          epi_week: number | null
          epi_year: number | null
          file_name: string
          id: string
          period_end: string
          period_start: string
          registration_snapshot: string | null
          report_type: string
          signature_method: string
          signed_at: string
          source_daily_record_id: string | null
          status: string
          storage_path: string
          uploaded_at: string | null
        }
        ComputedFields: never
        Insert: {
          agent_name_snapshot: string
          agent_profile_id: string
          created_at?: string
          cycle_id: string
          document_sha256?: string | null
          epi_week?: number | null
          epi_year?: number | null
          file_name: string
          id?: string
          period_end: string
          period_start: string
          registration_snapshot?: string | null
          report_type: string
          signature_method?: string
          signed_at?: string
          source_daily_record_id?: string | null
          status?: string
          storage_path: string
          uploaded_at?: string | null
        }
        Update: {
          agent_name_snapshot?: string
          agent_profile_id?: string
          created_at?: string
          cycle_id?: string
          document_sha256?: string | null
          epi_week?: number | null
          epi_year?: number | null
          file_name?: string
          id?: string
          period_end?: string
          period_start?: string
          registration_snapshot?: string | null
          report_type?: string
          signature_method?: string
          signed_at?: string
          source_daily_record_id?: string | null
          status?: string
          storage_path?: string
          uploaded_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "signed_bulletin_archive_agent_profile_id_fkey"
            columns: ["agent_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "signed_bulletin_archive_cycle_id_fkey"
            columns: ["cycle_id"]
            isOneToOne: false
            referencedRelation: "cycle_coverage_summary"
            referencedColumns: ["cycle_id"]
          },
          {
            foreignKeyName: "signed_bulletin_archive_cycle_id_fkey"
            columns: ["cycle_id"]
            isOneToOne: false
            referencedRelation: "cycles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "signed_bulletin_archive_source_daily_record_id_fkey"
            columns: ["source_daily_record_id"]
            isOneToOne: false
            referencedRelation: "daily_work_records"
            referencedColumns: ["id"]
          },
        ]
      }
      streets: {
        Row: {
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          name: string
        }
        Update: {
          id?: string
          name?: string
        }
        Relationships: []
      }
      subareas: {
        Row: {
          id: string
          locality_id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          locality_id: string
          name: string
        }
        Update: {
          id?: string
          locality_id?: string
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "subareas_locality_id_fkey"
            columns: ["locality_id"]
            isOneToOne: false
            referencedRelation: "localities"
            referencedColumns: ["id"]
          },
        ]
      }
      supabase_keep_alive: {
        Row: {
          created_at: string | null
          error_message: string | null
          id: string
          ping_source: string | null
          ping_timestamp: string | null
          response_time_ms: number | null
          status: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          error_message?: string | null
          id?: string
          ping_source?: string | null
          ping_timestamp?: string | null
          response_time_ms?: number | null
          status?: string | null
        }
        Update: {
          created_at?: string | null
          error_message?: string | null
          id?: string
          ping_source?: string | null
          ping_timestamp?: string | null
          response_time_ms?: number | null
          status?: string | null
        }
        Relationships: []
      }
      system_settings: {
        Row: {
          access_scope: string
          id: string
          updated_at: string | null
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          access_scope?: string
          id?: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          access_scope?: string
          id?: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "system_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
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
      vehicles: {
        Row: {
          brand: string | null
          color: string | null
          created_at: string
          id: string
          license_plate: string
          model: string | null
          observations: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          brand?: string | null
          color?: string | null
          created_at?: string
          id?: string
          license_plate: string
          model?: string | null
          observations?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          brand?: string | null
          color?: string | null
          created_at?: string
          id?: string
          license_plate?: string
          model?: string | null
          observations?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      visit_deposits: {
        Row: {
          description: string | null
          focus_found: boolean | null
          id: string
          is_eliminated: boolean | null
          is_positive: boolean | null
          is_treated: boolean | null
          quantity: number | null
          type_code: string
          visit_id: string
        }
        ComputedFields: never
        Insert: {
          description?: string | null
          focus_found?: boolean | null
          id?: string
          is_eliminated?: boolean | null
          is_positive?: boolean | null
          is_treated?: boolean | null
          quantity?: number | null
          type_code: string
          visit_id: string
        }
        Update: {
          description?: string | null
          focus_found?: boolean | null
          id?: string
          is_eliminated?: boolean | null
          is_positive?: boolean | null
          is_treated?: boolean | null
          quantity?: number | null
          type_code?: string
          visit_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "visit_deposits_visit_id_fkey"
            columns: ["visit_id"]
            isOneToOne: false
            referencedRelation: "visits"
            referencedColumns: ["id"]
          },
        ]
      }
      visits: {
        Row: {
          activity_type: Database["public"]["Enums"]["activity_type"]
          agent_id: string
          block_id: string | null
          cycle_id: string
          elimination_amount: number | null
          elimination_done: boolean | null
          field_work_session_id: string | null
          focus_analysis_status: string | null
          focus_result_version: number
          guidance_given: boolean | null
          has_focus: boolean | null
          id: string
          is_recovered: boolean | null
          larvicide_unit: string | null
          notes: string | null
          property_id: string
          sample_collected: boolean | null
          status: Database["public"]["Enums"]["visit_status"]
          treated_deposits: number | null
          treatment_amount: number | null
          treatment_applied: boolean | null
          tubitos_coletados: number | null
          visit_date: string
          week_id: string | null
          week_number: number | null
          year: number | null
        }
        ComputedFields: never
        Insert: {
          activity_type?: Database["public"]["Enums"]["activity_type"]
          agent_id: string
          block_id?: string | null
          cycle_id: string
          elimination_amount?: number | null
          elimination_done?: boolean | null
          field_work_session_id?: string | null
          focus_analysis_status?: string | null
          focus_result_version?: number
          guidance_given?: boolean | null
          has_focus?: boolean | null
          id?: string
          is_recovered?: boolean | null
          larvicide_unit?: string | null
          notes?: string | null
          property_id: string
          sample_collected?: boolean | null
          status: Database["public"]["Enums"]["visit_status"]
          treated_deposits?: number | null
          treatment_amount?: number | null
          treatment_applied?: boolean | null
          tubitos_coletados?: number | null
          visit_date?: string
          week_id?: string | null
          week_number?: number | null
          year?: number | null
        }
        Update: {
          activity_type?: Database["public"]["Enums"]["activity_type"]
          agent_id?: string
          block_id?: string | null
          cycle_id?: string
          elimination_amount?: number | null
          elimination_done?: boolean | null
          field_work_session_id?: string | null
          focus_analysis_status?: string | null
          focus_result_version?: number
          guidance_given?: boolean | null
          has_focus?: boolean | null
          id?: string
          is_recovered?: boolean | null
          larvicide_unit?: string | null
          notes?: string | null
          property_id?: string
          sample_collected?: boolean | null
          status?: Database["public"]["Enums"]["visit_status"]
          treated_deposits?: number | null
          treatment_amount?: number | null
          treatment_applied?: boolean | null
          tubitos_coletados?: number | null
          visit_date?: string
          week_id?: string | null
          week_number?: number | null
          year?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "visits_block_id_fkey"
            columns: ["block_id"]
            isOneToOne: false
            referencedRelation: "blocks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visits_cycle_id_fkey"
            columns: ["cycle_id"]
            isOneToOne: false
            referencedRelation: "cycle_coverage_summary"
            referencedColumns: ["cycle_id"]
          },
          {
            foreignKeyName: "visits_cycle_id_fkey"
            columns: ["cycle_id"]
            isOneToOne: false
            referencedRelation: "cycles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visits_field_work_session_id_fkey"
            columns: ["field_work_session_id"]
            isOneToOne: false
            referencedRelation: "field_work_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visits_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visits_week_id_fkey"
            columns: ["week_id"]
            isOneToOne: false
            referencedRelation: "weeks"
            referencedColumns: ["id"]
          },
        ]
      }
      visits_backfill_report: {
        Row: {
          agent_id: string | null
          block_id: string | null
          created_at: string
          cycle_id: string | null
          id: string
          property_id: string | null
          reason: string
          visit_date: string | null
          visit_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string | null
          block_id?: string | null
          created_at?: string
          cycle_id?: string | null
          id?: string
          property_id?: string | null
          reason: string
          visit_date?: string | null
          visit_id: string
        }
        Update: {
          agent_id?: string | null
          block_id?: string | null
          created_at?: string
          cycle_id?: string | null
          id?: string
          property_id?: string | null
          reason?: string
          visit_date?: string | null
          visit_id?: string
        }
        Relationships: []
      }
      weekly_bulletins: {
        Row: {
          abandoned_count: number | null
          agent_id: string | null
          closed_count: number | null
          commerce_count: number | null
          completion_percentage: number | null
          created_at: string | null
          cycle_id: string | null
          deposits_eliminated: Json | null
          deposits_inspected: Json | null
          deposits_positive: Json | null
          deposits_treated: Json | null
          end_date: string
          focal_treatment_count: number | null
          id: string
          infestation_index: number | null
          informed_count: number | null
          insecticide_amount: number | null
          insecticide_type: string | null
          inspected_count: number | null
          other_type_count: number | null
          pdf_url: string | null
          perifocal_treatment_count: number | null
          positive_focus_count: number | null
          positive_property_count: number | null
          refused_count: number | null
          residence_count: number | null
          start_date: string
          status: string | null
          strategic_point_count: number | null
          territory_property_count: number | null
          updated_at: string | null
          vacant_lot_count: number | null
          visited_count: number | null
          week_number: number
          worked_property_count: number | null
        }
        ComputedFields: never
        Insert: {
          abandoned_count?: number | null
          agent_id?: string | null
          closed_count?: number | null
          commerce_count?: number | null
          completion_percentage?: number | null
          created_at?: string | null
          cycle_id?: string | null
          deposits_eliminated?: Json | null
          deposits_inspected?: Json | null
          deposits_positive?: Json | null
          deposits_treated?: Json | null
          end_date: string
          focal_treatment_count?: number | null
          id?: string
          infestation_index?: number | null
          informed_count?: number | null
          insecticide_amount?: number | null
          insecticide_type?: string | null
          inspected_count?: number | null
          other_type_count?: number | null
          pdf_url?: string | null
          perifocal_treatment_count?: number | null
          positive_focus_count?: number | null
          positive_property_count?: number | null
          refused_count?: number | null
          residence_count?: number | null
          start_date: string
          status?: string | null
          strategic_point_count?: number | null
          territory_property_count?: number | null
          updated_at?: string | null
          vacant_lot_count?: number | null
          visited_count?: number | null
          week_number: number
          worked_property_count?: number | null
        }
        Update: {
          abandoned_count?: number | null
          agent_id?: string | null
          closed_count?: number | null
          commerce_count?: number | null
          completion_percentage?: number | null
          created_at?: string | null
          cycle_id?: string | null
          deposits_eliminated?: Json | null
          deposits_inspected?: Json | null
          deposits_positive?: Json | null
          deposits_treated?: Json | null
          end_date?: string
          focal_treatment_count?: number | null
          id?: string
          infestation_index?: number | null
          informed_count?: number | null
          insecticide_amount?: number | null
          insecticide_type?: string | null
          inspected_count?: number | null
          other_type_count?: number | null
          pdf_url?: string | null
          perifocal_treatment_count?: number | null
          positive_focus_count?: number | null
          positive_property_count?: number | null
          refused_count?: number | null
          residence_count?: number | null
          start_date?: string
          status?: string | null
          strategic_point_count?: number | null
          territory_property_count?: number | null
          updated_at?: string | null
          vacant_lot_count?: number | null
          visited_count?: number | null
          week_number?: number
          worked_property_count?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "weekly_bulletins_cycle_id_fkey"
            columns: ["cycle_id"]
            isOneToOne: false
            referencedRelation: "cycle_coverage_summary"
            referencedColumns: ["cycle_id"]
          },
          {
            foreignKeyName: "weekly_bulletins_cycle_id_fkey"
            columns: ["cycle_id"]
            isOneToOne: false
            referencedRelation: "cycles"
            referencedColumns: ["id"]
          },
        ]
      }
      weeks: {
        Row: {
          created_at: string | null
          cycle_id: string
          end_date: string
          id: string
          number: number
          start_date: string
          status: Database["public"]["Enums"]["week_status"]
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          cycle_id: string
          end_date: string
          id?: string
          number: number
          start_date: string
          status?: Database["public"]["Enums"]["week_status"]
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          cycle_id?: string
          end_date?: string
          id?: string
          number?: number
          start_date?: string
          status?: Database["public"]["Enums"]["week_status"]
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "weeks_cycle_id_fkey"
            columns: ["cycle_id"]
            isOneToOne: false
            referencedRelation: "cycle_coverage_summary"
            referencedColumns: ["cycle_id"]
          },
          {
            foreignKeyName: "weeks_cycle_id_fkey"
            columns: ["cycle_id"]
            isOneToOne: false
            referencedRelation: "cycles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      annual_report_summary: {
        Row: {
          completed_cycles: number | null
          properties_worked: number | null
          total_cycles: number | null
          total_focus: number | null
          total_treatments: number | null
          total_visits: number | null
          year: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      cycle_coverage_summary: {
        Row: {
          coverage_percentage: number | null
          cycle_id: string | null
          cycle_name: string | null
          total_properties: number | null
          worked_properties: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      keep_alive_status: {
        Row: {
          failed_pings: number | null
          last_ping: string | null
          minutes_since_last_ping: number | null
          sources_count: number | null
          success_rate: number | null
          successful_pings: number | null
          total_pings: number | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      agent_integrity_check: { Args: { _fix?: boolean }; Returns: Json }
      auto_data_audit_snapshot: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      autoheal_agent: { Args: { _user_id: string }; Returns: string }
      calculate_daily_metrics_v2: {
        Args: { p_agent_id: string; p_cycle_id: string; p_work_date: string }
        Returns: {
          accuracy: number
          closed_count: number
          pending_count: number
          total_properties: number
          visited_count: number
        }[]
      }
      can_supervise_user: { Args: { target_user_id: string }; Returns: boolean }
      check_and_alert_hibernation: {
        Args: Record<PropertyKey, never>
        Returns: {
          action_required: string
          alert_level: string
          is_critical: boolean
          message: string
        }[]
      }
      check_block_completion: {
        Args: { p_block_id: string; p_cycle_id: string }
        Returns: undefined
      }
      check_hibernation_status: {
        Args: Record<PropertyKey, never>
        Returns: {
          is_hibernated: boolean
          last_activity: string
          minutes_since_activity: number
          recommendation: string
        }[]
      }
      cleanup_demo_data: { Args: Record<PropertyKey, never>; Returns: Json }
      cleanup_old_pings: {
        Args: Record<PropertyKey, never>
        Returns: {
          deleted_count: number
          message: string
        }[]
      }
      close_week: { Args: { _week_id: string }; Returns: Json }
      daily_activity_report: {
        Args: Record<PropertyKey, never>
        Returns: {
          app_pings: number
          data: string
          github_pings: number
          manual_pings: number
          success_rate: number
          total_pings: number
        }[]
      }
      data_audit_report: { Args: Record<PropertyKey, never>; Returns: Json }
      dwr_write_allowed: {
        Args: { _agent_id: string; _legacy_agent_id: string }
        Returns: boolean
      }
      ensure_annual_cycles: {
        Args: { target_year: number }
        Returns: undefined
      }
      ensure_block: {
        Args: { _locality?: string; _number: string }
        Returns: string
      }
      finalize_shift_pendencies: {
        Args: { p_agent_id: string; p_cycle_id: string; p_date: string }
        Returns: Json
      }
      get_coordinator_data: {
        Args: { p_user_id: string }
        Returns: {
          city: string
          coordinator_id: string
          email: string
          full_name: string
          id: string
          is_active: boolean
          registration_number: string
          role: string
          supervisor_id: string
        }[]
      }
      get_correct_metrics: {
        Args: { p_agent_id: string; p_cycle_id: string; p_work_date: string }
        Returns: {
          closed_count: number
          pending_count: number
          total_properties: number
          visited_count: number
        }[]
      }
      get_current_cycle: {
        Args: Record<PropertyKey, never>
        Returns: {
          created_at: string
          end_date: string
          id: string
          name: string
          number: number | null
          start_date: string
          status: Database["public"]["Enums"]["cycle_status"]
          updated_at: string | null
          year: number | null
        }
        SetofOptions: {
          from: "*"
          to: "cycles"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      get_epi_week: { Args: { d: string }; Returns: number }
      get_operational_block_status: {
        Args: { _block_id: string; _work_date: string }
        Returns: {
          block_id: string
          closed: number
          completion_percentage: number
          pending: number
          recovered: number
          refused: number
          status: string
          total: number
          visited: number
          work_date: string
        }[]
      }
      get_session_visits: {
        Args: { _agent_id: string; _session_date: string }
        Returns: {
          activity_type: Database["public"]["Enums"]["activity_type"]
          agent_id: string
          block_id: string | null
          cycle_id: string
          elimination_amount: number | null
          elimination_done: boolean | null
          field_work_session_id: string | null
          focus_analysis_status: string | null
          focus_result_version: number
          guidance_given: boolean | null
          has_focus: boolean | null
          id: string
          is_recovered: boolean | null
          larvicide_unit: string | null
          notes: string | null
          property_id: string
          sample_collected: boolean | null
          status: Database["public"]["Enums"]["visit_status"]
          treated_deposits: number | null
          treatment_amount: number | null
          treatment_applied: boolean | null
          tubitos_coletados: number | null
          visit_date: string
          week_id: string | null
          week_number: number | null
          year: number | null
        }[]
        SetofOptions: {
          from: "*"
          to: "visits"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_user_role: { Args: { u_id: string }; Returns: string }
      has_active_profile: { Args: { _user_id: string }; Returns: boolean }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      health_check: {
        Args: Record<PropertyKey, never>
        Returns: {
          database_active: boolean
          keep_alive_recorded: boolean
          status: string
        }[]
      }
      identify_focus_deposits: {
        Args: { p_deposits: string[]; p_reason: string; p_visit: string }
        Returns: undefined
      }
      is_territory_manager: { Args: { _user_id: string }; Returns: boolean }
      list_focus_samples: {
        Args: { p_cycle?: string; p_offset?: number; p_status?: string }
        Returns: Json
      }
      list_focus_samples_v2: {
        Args: {
          p_agent?: string
          p_cycle?: string
          p_from?: string
          p_offset?: number
          p_search?: string
          p_status?: string
          p_to?: string
        }
        Returns: Json
      }
      log_activity: {
        Args: { source_type: string }
        Returns: {
          logged: boolean
          message: string
        }[]
      }
      operational_date: { Args: { ts: string }; Returns: string }
      rebuild_daily_work_records: {
        Args: { _agent?: string; _from?: string; _to?: string }
        Returns: Json
      }
      recompute_block_progress: {
        Args: { _agent_id: string; _block_number: string; _cycle_id: string }
        Returns: {
          agent_id: string
          block_number: string
          closed_properties: number
          completed_at: string | null
          completion_percentage: number
          created_at: string
          cycle_id: string
          id: string
          last_operational_date: string | null
          last_sync: string | null
          last_visit_at: string | null
          negative_focus: number
          pe_properties: number
          pending_properties: number
          positive_focus: number
          recovered_properties: number
          started_at: string | null
          status: string
          tb_properties: number
          total_properties: number
          updated_at: string
          visited_properties: number
        }
        SetofOptions: {
          from: "*"
          to: "block_progress"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      reconcile_rg_integrity: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      record_focus_result: {
        Args: {
          p_analysis_date: string
          p_positive: string[]
          p_reason: string
          p_reference: string
          p_request: string
          p_status: string
          p_version: number
          p_visit: string
        }
        Returns: number
      }
      recover_session_visits: { Args: { _session_id: string }; Returns: Json }
      regenerate_cycle_weeks: {
        Args: { _cycle_id: string }
        Returns: undefined
      }
      resolve_cycle_week: {
        Args: { _date: string }
        Returns: {
          cycle_id: string
          week_id: string
          week_number: number
        }[]
      }
      rg_integrity_check: { Args: Record<PropertyKey, never>; Returns: Json }
      save_data_audit_snapshot: {
        Args: {
          _actions_count?: number
          _alerts_count?: number
          _module_scores: Json
          _score: number
        }
        Returns: string
      }
      set_block_current_street: {
        Args: { _block_id: string; _street: string }
        Returns: undefined
      }
      set_block_location: {
        Args: {
          _address: string
          _block_id: string
          _city: string
          _latitude: number
          _location_source: string
          _longitude: number
          _neighborhood: string
        }
        Returns: undefined
      }
      set_block_status: {
        Args: { _block_id: string; _status: string }
        Returns: undefined
      }
      set_managed_user_role: {
        Args: {
          p_role: Database["public"]["Enums"]["app_role"]
          p_user_id: string
        }
        Returns: undefined
      }
      signed_bulletin_epi_week_matches: {
        Args: { p_end: string; p_start: string; p_week: number; p_year: number }
        Returns: boolean
      }
      sync_cycle_statuses: { Args: Record<PropertyKey, never>; Returns: Json }
      validate_end_session: {
        Args: { p_agent_id: string; p_cycle_id: string; p_work_date: string }
        Returns: {
          can_end_session: boolean
          last_record_date: string
          message: string
          total_days_worked: number
        }[]
      }
    }
    Enums: {
      activity_type: "routine" | "infestation_survey" | "pending"
      app_role:
        | "admin"
        | "supervisor"
        | "agent"
        | "admin_master"
        | "coordenador"
        | "agente"
      block_status: "not_started" | "in_progress" | "completed"
      cycle_status: "not_started" | "in_progress" | "finished"
      property_status:
        | "active"
        | "pending"
        | "deactivated"
        | "absent"
        | "not_located"
        | "unoccupied"
        | "demolished"
        | "visited"
      property_type:
        | "residence"
        | "commerce"
        | "vacant_lot"
        | "strategic_point"
        | "others"
      recovery_result:
        | "closed"
        | "refused"
        | "absent"
        | "not_located"
        | "not_done"
        | "visited"
        | "unoccupied"
        | "demolished"
      user_role_type: "admin_master" | "coordenador" | "supervisor" | "agente"
      visit_status: "visited" | "closed" | "refused" | "abandoned"
      week_status: "open" | "closed"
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
      activity_type: ["routine", "infestation_survey", "pending"],
      app_role: [
        "admin",
        "supervisor",
        "agent",
        "admin_master",
        "coordenador",
        "agente",
      ],
      block_status: ["not_started", "in_progress", "completed"],
      cycle_status: ["not_started", "in_progress", "finished"],
      property_status: [
        "active",
        "pending",
        "deactivated",
        "absent",
        "not_located",
        "unoccupied",
        "demolished",
        "visited",
      ],
      property_type: [
        "residence",
        "commerce",
        "vacant_lot",
        "strategic_point",
        "others",
      ],
      recovery_result: [
        "closed",
        "refused",
        "absent",
        "not_located",
        "not_done",
        "visited",
        "unoccupied",
        "demolished",
      ],
      user_role_type: ["admin_master", "coordenador", "supervisor", "agente"],
      visit_status: ["visited", "closed", "refused", "abandoned"],
      week_status: ["open", "closed"],
    },
  },
} as const
