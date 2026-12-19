// AUTO-GENERATED — do not edit.
// Source: npx supabase@3.6.0 gen types typescript --local
// Schemas: public + auth_api + graph_api + research_api (api and private are deliberately not exposed to any client).


export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {

  "auth_api": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "bootstrap_account":
{ Args: { "p_username": string,"p_workspace_name": string }; Returns: string
                           },
"get_session_context":
{ Args: Record<PropertyKey, never>; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"graph_api": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "archive_connection":
{ Args: { "p_connection_id": string,"p_expected_version": number,"p_workspace_id": string }; Returns: Json
                           },
"archive_observation":
{ Args: { "p_expected_version": number,"p_observation_id": string,"p_workspace_id": string }; Returns: Json
                           },
"create_cluster":
{ Args: { "p_input": Json,"p_workspace_id": string }; Returns: Json
                           },
"create_connection":
{ Args: { "p_idempotency_key": string,"p_input": Json,"p_request_hash": string,"p_workspace_id": string }; Returns: Json
                           },
"create_observation":
{ Args: { "p_idempotency_key": string,"p_input": Json,"p_request_hash": string,"p_workspace_id": string }; Returns: Json
                           },
"get_clusters":
{ Args: { "p_workspace_id": string }; Returns: Json
                           },
"get_connection":
{ Args: { "p_connection_id": string,"p_workspace_id": string }; Returns: Json
                           },
"get_graph_snapshot":
{ Args: { "p_view_key"?: string,"p_workspace_id": string }; Returns: Json
                           },
"get_layout":
{ Args: { "p_view_key": string,"p_workspace_id": string }; Returns: Json
                           },
"get_observation":
{ Args: { "p_observation_id": string,"p_workspace_id": string }; Returns: Json
                           },
"patch_layout":
{ Args: { "p_expected_version": number,"p_positions": Json,"p_view_key": string,"p_viewport"?: Json,"p_workspace_id": string }; Returns: Json
                           },
"preview_archive":
{ Args: { "p_entity_id": string,"p_entity_type": string,"p_workspace_id": string }; Returns: Json
                           },
"search_knowledge":
{ Args: { "p_text": string,"p_workspace_id": string }; Returns: Json
                           },
"update_cluster":
{ Args: { "p_cluster_id": string,"p_input": Json,"p_workspace_id": string }; Returns: Json
                           },
"update_connection":
{ Args: { "p_connection_id": string,"p_input": Json,"p_workspace_id": string }; Returns: Json
                           },
"update_observation":
{ Args: { "p_input": Json,"p_observation_id": string,"p_workspace_id": string }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "cluster_members": {
                  Row: {
                    "cluster_id": string,"created_at": string,"observation_id": string,"ordinal": number,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cluster_id": string,"created_at"?: string,"observation_id": string,"ordinal": number,"workspace_id": string
                  }
                  Update: {
                    "cluster_id"?: string,"created_at"?: string,"observation_id"?: string,"ordinal"?: number,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "cluster_members_cluster_fk"
      columns: ["workspace_id","cluster_id"]
isOneToOne: false
      referencedRelation: "clusters"
      referencedColumns: ["workspace_id","id"]
    },{
      foreignKeyName: "cluster_members_observation_fk"
      columns: ["workspace_id","observation_id"]
isOneToOne: false
      referencedRelation: "observations"
      referencedColumns: ["workspace_id","id"]
    }
                  ]
                },"clusters": {
                  Row: {
                    "created_at": string,"created_by": string,"id": string,"label": string,"safe_summary": string,"status": string,"updated_at": string,"version": number,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by": string,"id": string,"label": string,"safe_summary"?: string,"status"?: string,"updated_at"?: string,"version"?: number,"workspace_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string,"id"?: string,"label"?: string,"safe_summary"?: string,"status"?: string,"updated_at"?: string,"version"?: number,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "clusters_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"connection_members": {
                  Row: {
                    "connection_id": string,"created_at": string,"observation_id": string,"ordinal": number,"role": string | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "connection_id": string,"created_at"?: string,"observation_id": string,"ordinal": number,"role"?: string | null,"workspace_id": string
                  }
                  Update: {
                    "connection_id"?: string,"created_at"?: string,"observation_id"?: string,"ordinal"?: number,"role"?: string | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "connection_members_connection_fk"
      columns: ["workspace_id","connection_id"]
isOneToOne: false
      referencedRelation: "connections"
      referencedColumns: ["workspace_id","id"]
    },{
      foreignKeyName: "connection_members_observation_fk"
      columns: ["workspace_id","observation_id"]
isOneToOne: false
      referencedRelation: "observations"
      referencedColumns: ["workspace_id","id"]
    }
                  ]
                },"connections": {
                  Row: {
                    "active_revision_id": string | null,"created_at": string,"created_by": string,"id": string,"kind": string,"rationale": string | null,"safe_summary": string,"status": string,"style": Json | null,"title": string | null,"updated_at": string,"version": number,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active_revision_id"?: string | null,"created_at"?: string,"created_by": string,"id"?: string,"kind": string,"rationale"?: string | null,"safe_summary"?: string,"status"?: string,"style"?: Json | null,"title"?: string | null,"updated_at"?: string,"version"?: number,"workspace_id": string
                  }
                  Update: {
                    "active_revision_id"?: string | null,"created_at"?: string,"created_by"?: string,"id"?: string,"kind"?: string,"rationale"?: string | null,"safe_summary"?: string,"status"?: string,"style"?: Json | null,"title"?: string | null,"updated_at"?: string,"version"?: number,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "connections_workspace_fk"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"graph_layout_positions": {
                  Row: {
                    "layout_id": string,"observation_id": string,"pinned": boolean,"updated_at": string,"workspace_id": string,"x": number,"y": number
                  }
                  ComputedFields: never
                  Insert: {
                    "layout_id": string,"observation_id": string,"pinned"?: boolean,"updated_at"?: string,"workspace_id": string,"x": number,"y": number
                  }
                  Update: {
                    "layout_id"?: string,"observation_id"?: string,"pinned"?: boolean,"updated_at"?: string,"workspace_id"?: string,"x"?: number,"y"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "graph_layout_positions_layout_fk"
      columns: ["workspace_id","layout_id"]
isOneToOne: false
      referencedRelation: "graph_layouts"
      referencedColumns: ["workspace_id","id"]
    },{
      foreignKeyName: "graph_layout_positions_observation_fk"
      columns: ["workspace_id","observation_id"]
isOneToOne: false
      referencedRelation: "observations"
      referencedColumns: ["workspace_id","id"]
    }
                  ]
                },"graph_layouts": {
                  Row: {
                    "created_at": string,"id": string,"updated_at": string,"user_id": string,"version": number,"view_key": string,"viewport": NonNullable<Json>,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"updated_at"?: string,"user_id": string,"version"?: number,"view_key": string,"viewport"?: NonNullable<Json>,"workspace_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"updated_at"?: string,"user_id"?: string,"version"?: number,"view_key"?: string,"viewport"?: NonNullable<Json>,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "graph_layouts_workspace_fk"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"observations": {
                  Row: {
                    "active_revision_id": string | null,"created_at": string,"created_by": string,"dimension": string | null,"id": string,"kind": string,"origin": string,"raw_context": Json | null,"safe_summary": string,"status": string,"tags": (string)[],"title": string,"updated_at": string,"version": number,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active_revision_id"?: string | null,"created_at"?: string,"created_by": string,"dimension"?: string | null,"id"?: string,"kind": string,"origin": string,"raw_context"?: Json | null,"safe_summary"?: string,"status"?: string,"tags"?: (string)[],"title": string,"updated_at"?: string,"version"?: number,"workspace_id": string
                  }
                  Update: {
                    "active_revision_id"?: string | null,"created_at"?: string,"created_by"?: string,"dimension"?: string | null,"id"?: string,"kind"?: string,"origin"?: string,"raw_context"?: Json | null,"safe_summary"?: string,"status"?: string,"tags"?: (string)[],"title"?: string,"updated_at"?: string,"version"?: number,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "observations_workspace_fk"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "avatar_path": string | null,"bio": string,"created_at": string,"preferences": NonNullable<Json>,"updated_at": string,"user_id": string,"username": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "avatar_path"?: string | null,"bio"?: string,"created_at"?: string,"preferences"?: NonNullable<Json>,"updated_at"?: string,"user_id": string,"username": string,"version"?: number
                  }
                  Update: {
                    "avatar_path"?: string | null,"bio"?: string,"created_at"?: string,"preferences"?: NonNullable<Json>,"updated_at"?: string,"user_id"?: string,"username"?: string,"version"?: number
                  }
                  Relationships: [

                  ]
                },"research_entries": {
                  Row: {
                    "connection_id": string | null,"content": NonNullable<Json>,"created_at": string,"created_by": string,"id": string,"observation_id": string | null,"safe_summary": string,"title": string | null,"type": string,"updated_at": string,"version": number,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "connection_id"?: string | null,"content": NonNullable<Json>,"created_at"?: string,"created_by": string,"id"?: string,"observation_id"?: string | null,"safe_summary"?: string,"title"?: string | null,"type": string,"updated_at"?: string,"version"?: number,"workspace_id": string
                  }
                  Update: {
                    "connection_id"?: string | null,"content"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string,"id"?: string,"observation_id"?: string | null,"safe_summary"?: string,"title"?: string | null,"type"?: string,"updated_at"?: string,"version"?: number,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "research_entries_connection_fk"
      columns: ["workspace_id","connection_id"]
isOneToOne: false
      referencedRelation: "connections"
      referencedColumns: ["workspace_id","id"]
    },{
      foreignKeyName: "research_entries_observation_fk"
      columns: ["workspace_id","observation_id"]
isOneToOne: false
      referencedRelation: "observations"
      referencedColumns: ["workspace_id","id"]
    },{
      foreignKeyName: "research_entries_workspace_fk"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"workspaces": {
                  Row: {
                    "created_at": string,"id": string,"name": string,"owner_id": string,"updated_at": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"name": string,"owner_id": string,"updated_at"?: string,"version"?: number
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"name"?: string,"owner_id"?: string,"updated_at"?: string,"version"?: number
                  }
                  Relationships: [

                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            [_ in never]: never
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"research_api": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "create_research_entry":
{ Args: { "p_idempotency_key": string,"p_input": Json,"p_request_hash": string,"p_workspace_id": string }; Returns: Json
                           },
"create_source":
{ Args: { "p_input": Json,"p_workspace_id": string }; Returns: Json
                           },
"delete_research_entry":
{ Args: { "p_entry_id": string,"p_expected_version": number,"p_idempotency_key": string,"p_request_hash": string }; Returns: Json
                           },
"get_learning":
{ Args: { "p_entity_id": string,"p_entity_type": string,"p_workspace_id": string }; Returns: Json
                           },
"get_learning_revision":
{ Args: { "p_entity_id": string,"p_entity_type": string,"p_revision_id": string,"p_workspace_id": string }; Returns: Json
                           },
"link_source":
{ Args: { "p_entity_id": string,"p_entity_type": string,"p_input": Json,"p_workspace_id": string }; Returns: Json
                           },
"list_research_entries":
{ Args: { "p_entity_id": string,"p_entity_type": string,"p_workspace_id": string }; Returns: Json
                           },
"list_research_revisions":
{ Args: { "p_entity_id": string,"p_entity_type": string,"p_workspace_id": string }; Returns: Json
                           },
"list_sources":
{ Args: { "p_workspace_id": string }; Returns: Json
                           },
"resolve_research_creation":
{ Args: { "p_idempotency_key": string,"p_workspace_id": string }; Returns: Json
                           },
"reveal_learning":
{ Args: { "p_entity_id": string,"p_entity_type": string,"p_revision_id": string,"p_workspace_id": string }; Returns: Json
                           },
"unlink_source":
{ Args: { "p_entity_id": string,"p_entity_type": string,"p_link_id": string,"p_workspace_id": string }; Returns: Json
                           },
"update_research_entry":
{ Args: { "p_entry_id": string,"p_expected_version": number,"p_input": Json }; Returns: Json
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

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "auth_api": {
          Enums: {

          }
        },"graph_api": {
          Enums: {

          }
        },"graphql_public": {
          Enums: {

          }
        },"public": {
          Enums: {

          }
        },"research_api": {
          Enums: {

          }
        }
} as const
