// AUTO-GENERATED — do not edit.
// Source: npx supabase@3.6.0 gen types typescript --local
// Schema: public (the private schema is deliberately not exposed to any client).


export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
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
            "connection_members": {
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
            "dblink":
{ Args: { "": string }; Returns: Record<string, unknown>[]
                           },
"dblink_cancel_query":
{ Args: { "": string }; Returns: string
                           },
"dblink_close":
{ Args: { "": string }; Returns: string
                           },
"dblink_connect":
{ Args: { "": string }; Returns: string
                           },
"dblink_connect_u":
{ Args: { "": string }; Returns: string
                           },
"dblink_current_query":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"dblink_disconnect":
{ Args: Record<PropertyKey, never>; Returns: string
                           } |
{ Args: { "": string }; Returns: string
                           },
"dblink_error_message":
{ Args: { "": string }; Returns: string
                           },
"dblink_exec":
{ Args: { "": string }; Returns: string
                           },
"dblink_fdw_validator":
{ Args: { "catalog": unknown,"options": (string)[] }; Returns: undefined
                           },
"dblink_get_connections":
{ Args: Record<PropertyKey, never>; Returns: (string)[]
                           },
"dblink_get_notify":
{ Args: { "conname": string }; Returns: Record<string, unknown>[]
                           } |
{ Args: Record<PropertyKey, never>; Returns: Record<string, unknown>[]
                           },
"dblink_get_pkey":
{ Args: { "": string }; Returns: Database["public"]['CompositeTypes']["dblink_pkey_results"][]
                          SetofOptions: {
        from: "*"
        to: "dblink_pkey_results"
        isOneToOne: false
        isSetofReturn: true
      } },
"dblink_get_result":
{ Args: { "": string }; Returns: Record<string, unknown>[]
                           },
"dblink_is_busy":
{ Args: { "": string }; Returns: number
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            "dblink_pkey_results": {
                        "position": number | null,"colname": string | null
                      }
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
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            
          }
        }
} as const
