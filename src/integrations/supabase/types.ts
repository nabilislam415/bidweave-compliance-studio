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
    PostgrestVersion: "17.2"
  }
  public: {
    Tables: {
      ai_daily_usage: {
        Row: {
          calls: number
          day: string
        }
        ComputedFields: never
        Insert: {
          calls?: number
          day: string
        }
        Update: {
          calls?: number
          day?: string
        }
        Relationships: []
      }
      audit_events: {
        Row: {
          acting_role: string
          action: string
          created_at: string
          entity_id: string | null
          id: string
          opportunity_id: string | null
          reason: string
          session_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          acting_role: string
          action: string
          created_at?: string
          entity_id?: string | null
          id?: string
          opportunity_id?: string | null
          reason?: string
          session_id: string
          workspace_id: string
        }
        Update: {
          acting_role?: string
          action?: string
          created_at?: string
          entity_id?: string | null
          id?: string
          opportunity_id?: string | null
          reason?: string
          session_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "audit_events_opportunity_id_workspace_id_fkey"
            columns: ["opportunity_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "audit_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      invitations: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          label: string
          opportunity_id: string
          redeemed_at: string | null
          redeemed_by: string | null
          revoked_at: string | null
          role: string
          token_hash: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at: string
          id?: string
          label?: string
          opportunity_id: string
          redeemed_at?: string | null
          redeemed_by?: string | null
          revoked_at?: string | null
          role: string
          token_hash: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          label?: string
          opportunity_id?: string
          redeemed_at?: string | null
          redeemed_by?: string | null
          revoked_at?: string | null
          role?: string
          token_hash?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "invitations_opportunity_id_workspace_id_fkey"
            columns: ["opportunity_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "invitations_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          created_at: string
          event_key: string
          id: string
          opportunity_id: string | null
          read_at: string | null
          reason: string
          recipient: string
          resolved_at: string | null
          tab: string
          title: string
          urgency: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_key: string
          id?: string
          opportunity_id?: string | null
          read_at?: string | null
          reason?: string
          recipient: string
          resolved_at?: string | null
          tab?: string
          title: string
          urgency: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          event_key?: string
          id?: string
          opportunity_id?: string | null
          read_at?: string | null
          reason?: string
          recipient?: string
          resolved_at?: string | null
          tab?: string
          title?: string
          urgency?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_opportunity_id_workspace_id_fkey"
            columns: ["opportunity_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "notifications_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      operation_results: {
        Row: {
          operation_key: string
          result: NonNullable<Json>
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          operation_key: string
          result: NonNullable<Json>
          workspace_id: string
        }
        Update: {
          operation_key?: string
          result?: NonNullable<Json>
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "operation_results_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      opportunities: {
        Row: {
          created_at: string
          details: NonNullable<Json>
          id: string
          kind: string
          status: string
          title: string
          updated_at: string
          version: number
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          kind?: string
          status?: string
          title: string
          updated_at?: string
          version?: number
          workspace_id: string
        }
        Update: {
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          kind?: string
          status?: string
          title?: string
          updated_at?: string
          version?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "opportunities_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_items: {
        Row: {
          created_at: string
          id: string
          kind: string
          opportunity_id: string | null
          payload: NonNullable<Json>
          updated_at: string
          version: number
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          kind: string
          opportunity_id?: string | null
          payload?: NonNullable<Json>
          updated_at?: string
          version?: number
          workspace_id: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          opportunity_id?: string | null
          payload?: NonNullable<Json>
          updated_at?: string
          version?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_items_opportunity_id_workspace_id_fkey"
            columns: ["opportunity_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "workspace_items_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspaces: {
        Row: {
          ai_calls: number
          created_at: string
          expires_at: string
          id: string
          name: string
          owner_id: string
        }
        ComputedFields: never
        Insert: {
          ai_calls?: number
          created_at?: string
          expires_at?: string
          id?: string
          name?: string
          owner_id: string
        }
        Update: {
          ai_calls?: number
          created_at?: string
          expires_at?: string
          id?: string
          name?: string
          owner_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      active_requirement: { Args: { p: Json }; Returns: boolean }
      approval_blockers: { Args: { oid: string }; Returns: string[] }
      create_invitation: {
        Args: {
          hours: number
          invite_hash: string
          invite_label: string
          invite_role: string
          oid: string
          wid: string
        }
        Returns: Json
      }
      excluded_requirement: { Args: { p: Json }; Returns: boolean }
      has_opportunity_grant: { Args: { target: string }; Returns: boolean }
      invalidate_approval: { Args: { oid: string }; Returns: undefined }
      issue_approved_package: {
        Args: { oid: string; wid: string }
        Returns: Json
      }
      my_shared_opportunities: {
        Args: Record<PropertyKey, never>
        Returns: {
          expires_at: string
          invitation_id: string
          opportunity_id: string
          role: string
          title: string
          workspace_id: string
        }[]
      }
      proof_ok: {
        Args: { eid: string; needed_on: string; oid: string }
        Returns: boolean
      }
      redeem_invitation: { Args: { token: string }; Returns: Json }
      refresh_inbox: { Args: { wid: string }; Returns: number }
      revoke_invitation: { Args: { invite_id: string }; Returns: Json }
      run_workspace_command: {
        Args: {
          actor: string
          body: Json
          command: string
          expected_version: number
          oid?: string
          operation_key: string
          wid: string
        }
        Returns: Json
      }
      search_knowledge: {
        Args: { terms: string; wid: string }
        Returns: {
          body: string
          id: string
          rank: number
          source: string
          title: string
          valid_until: string
        }[]
      }
      stale_evidence: { Args: { eid: string }; Returns: undefined }
      start_workspace: { Args: Record<PropertyKey, never>; Returns: Json }
      word_count: { Args: { value: string }; Returns: number }
      workspace_command: {
        Args: {
          actor: string
          body: Json
          command: string
          expected_version: number
          oid: string
          operation_key: string
          wid: string
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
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
    Enums: {},
  },
} as const
