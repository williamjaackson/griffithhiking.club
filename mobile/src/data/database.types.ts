import type {
  GalleryAlbum,
  GalleryPage,
  GalleryPhoto,
} from "../domain/gallery";
import type { Photo } from "../domain/photos";
import type {
  ChatChannel,
  ChatHistory,
  ChatPerson,
  ChatMessage,
} from "../domain/chat";
import type { EventRoster } from "../domain/event-registrations";
import type { MemberProfile } from "../domain/member-profile";
type LeaderboardRow = {
  id: string;
  name: string;
  avatar_seed: string | null;
  role: string;
  rank: number;
  hikes: number;
  tied: boolean;
};
// Generated from local schema. expires_on accepts SQL NULL (not inferred by CLI).

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never;
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      graphql: {
        Args: {
          extensions?: Json;
          operationName?: string;
          query?: string;
          variables?: Json;
        };
        Returns: Json;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
  public: {
    Tables: {
      events: {
        Row: {
          cancelled_at: string | null;
          apply_url: string | null;
          description: string;
          detail: string;
          difficulty: string | null;
          distance: string;
          end_date: string | null;
          id: string;
          image_url: string | null;
          kind: string;
          place: string;
          published: boolean;
          registration_mode: string;
          start_date: string;
          title: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          apply_url?: string | null;
          description?: string;
          detail?: string;
          difficulty?: string | null;
          distance?: string;
          end_date?: string | null;
          id?: string;
          image_url?: string | null;
          kind: string;
          place: string;
          published?: boolean;
          registration_mode?: string;
          start_date: string;
          title: string;
          updated_at?: string;
        };
        Update: {
          apply_url?: string | null;
          description?: string;
          detail?: string;
          difficulty?: string | null;
          distance?: string;
          end_date?: string | null;
          id?: string;
          image_url?: string | null;
          kind?: string;
          place?: string;
          published?: boolean;
          registration_mode?: string;
          start_date?: string;
          title?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      members: {
        Row: {
          avatar_seed: string | null;
          created_at: string;
          id: string;
          name: string;
          number: string;
          phone: string | null;
          phone_verified_at: string | null;
          status: string;
          valid_until: string | null;
        };
        ComputedFields: "avatar_seed";
        Insert: {
          created_at?: string;
          id: string;
          name: string;
          number?: string;
          phone?: string | null;
          phone_verified_at?: string | null;
          status?: string;
          valid_until?: string | null;
        };
        Update: {
          created_at?: string;
          id?: string;
          name?: string;
          number?: string;
          phone?: string | null;
          phone_verified_at?: string | null;
          status?: string;
          valid_until?: string | null;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      chat_list: { Args: Record<string, never>; Returns: ChatChannel[] };
      chat_preferences: {
        Args: { open_to_anyone?: boolean };
        Returns: { openDms: boolean };
      };
      chat_dm_allowed: { Args: { target_member: string }; Returns: boolean };
      chat_open_dm: { Args: { target_member: string }; Returns: string };
      chat_event: { Args: { event_id: string }; Returns: string };
      chat_people: {
        Args: { search_query?: string; after_name?: string; after_id?: string };
        Returns: ChatPerson[];
      };
      gallery_albums: {
        Args: {
          search_query?: string;
          before_date?: string;
          before_id?: string;
        };
        Returns: GalleryAlbum[];
      };
      gallery_album: {
        Args: { event: string; after_seq?: number };
        Returns: GalleryPage;
      };
      gallery_prepare: {
        Args: {
          photo: string;
          event: string;
          file_name: string;
          mime: string;
          file_bytes: number;
          thumbnail_bytes: number;
          captured_at?: string | null;
          pixel_width: number;
          pixel_height: number;
        };
        Returns: GalleryPhoto & { published: boolean };
      };
      gallery_seen: {
        Args: { event: string; through_seq: number };
        Returns: undefined;
      };
      gallery_publish: { Args: { photo: string }; Returns: undefined };
      gallery_set_cover: {
        Args: { event: string; photo?: string | null };
        Returns: undefined;
      };
      gallery_delete: { Args: { photo: string }; Returns: undefined };
      chat_unread_window: {
        Args: { channel: string };
        Returns: ChatHistory & {
          hasOlder: boolean;
          hasNewer: boolean;
          unreadMessage: string | null;
        };
      };
      chat_message_window: {
        Args: { channel: string; target_message?: string; after_seq?: number };
        Returns: ChatHistory & { hasOlder: boolean; hasNewer: boolean };
      };
      chat_lock: {
        Args: { channel: string; locked: boolean };
        Returns: undefined;
      };
      chat_hide: { Args: { channel: string }; Returns: undefined };
      chat_notifications: {
        Args: { channel: string; mode: "all" | "mentions" | "muted" };
        Returns: undefined;
      };
      chat_history: {
        Args: { channel: string; before_seq?: number };
        Returns: ChatHistory;
      };
      chat_members: {
        Args: {
          channel: string;
          after_name?: string;
          after_id?: string;
          search_query?: string;
        };
        Returns: ChatPerson[];
      };
      chat_message_readers: {
        Args: { message: string; after_name?: string; after_id?: string };
        Returns: ChatPerson[];
      };
      chat_send: {
        Args: {
          channel: string;
          message_id: string;
          message_body: string;
          reply_to_message?: string;
          sender_id?: string;
          photo_ids?: string[];
          mentioned_members?: string[];
          mention_everyone?: boolean;
        };
        Returns: undefined;
      };
      chat_edit_message: {
        Args: {
          message: string;
          message_body: string;
          expected_version: string;
        };
        Returns: undefined;
      };
      chat_search: {
        Args: { channel: string; search_query: string; before_seq?: number };
        Returns: ChatMessage[];
      };
      chat_prepare_photo: {
        Args: {
          photo_id: string;
          channel: string;
          pixel_width: number;
          pixel_height: number;
          file_bytes: number;
          thumbnail_bytes: number;
          captured_at?: string | null;
        };
        Returns: Photo & { attached: boolean };
      };
      chat_pin: {
        Args: { message: string; pinned: boolean };
        Returns: undefined;
      };
      chat_pinned: { Args: { channel: string }; Returns: ChatMessage[] };
      chat_mention_people: {
        Args: { channel: string; search_query?: string };
        Returns: ChatPerson[];
      };
      chat_mute: {
        Args: { channel: string; muted: boolean };
        Returns: undefined;
      };
      chat_mark_read: {
        Args: { channel: string; through_seq: number };
        Returns: undefined;
      };
      chat_react: {
        Args: { message: string; reaction: string; enabled: boolean };
        Returns: undefined;
      };
      dm_block: {
        Args: { target: string; blocked: boolean };
        Returns: undefined;
      };
      my_dm_blocks: {
        Args: Record<PropertyKey, never>;
        Returns: { id: string; name: string }[];
      };
      moderation_queue: {
        Args: Record<PropertyKey, never>;
        Returns: import("../domain/moderation").ModerationQueue;
      };
      moderation_restore: { Args: { suspension: string }; Returns: undefined };
      moderation_decide: {
        Args: {
          case_id: string;
          action: import("../domain/moderation").ModerationDecision;
        };
        Returns: undefined;
      };
      report_content: {
        Args: {
          content_kind: import("../domain/moderation").ReportKind;
          target: string;
          reason: string;
        };
        Returns: undefined;
      };
      chat_delete_message: { Args: { message: string }; Returns: undefined };
      register_push_device: {
        Args: {
          device_id: string;
          push_token: string;
          device_platform: string;
        };
        Returns: undefined;
      };
      unregister_push_device: {
        Args: { device_id: string };
        Returns: undefined;
      };
      cancel_app_event: {
        Args: { event_id: string; expected_updated_at: string };
        Returns: undefined;
      };
      event_notification_audience: {
        Args: { event_id: string; action: string; include_pending?: boolean };
        Returns: number;
      };
      app_events: {
        Args: { event_id?: string | null; include_drafts?: boolean };
        Returns: (Database["public"]["Tables"]["events"]["Row"] & {
          registration_status: string;
          meeting_point: string;
          time_label: string;
          details_unlocked: boolean;
          organiser: {
            id: string;
            name: string;
            avatar_seed: string | null;
            role: string;
          } | null;
        })[];
      };
      member_directory: {
        Args: {
          search_query?: string;
          page_offset?: number;
          page_size?: number;
        };
        Returns: {
          total_count: number;
          matching_count: number;
          members: {
            id: string;
            name: string;
            avatar_seed: string | null;
            role: string;
          }[];
        };
      };
      organiser_options: {
        Args: { search_query?: string };
        Returns: {
          id: string;
          name: string;
          avatar_seed: string | null;
          role: string;
        }[];
      };
      set_member_role: {
        Args: {
          member_id: string;
          new_role: "default" | "manager" | "priority";
        };
        Returns: undefined;
      };
      register_for_event: { Args: { event_id: string }; Returns: undefined };
      cancel_event_registration: {
        Args: { event_id: string };
        Returns: undefined;
      };
      event_registration_roster: {
        Args: { event_id: string };
        Returns: EventRoster;
      };
      manage_event_registration: {
        Args: {
          event_id: string;
          member_id: string;
          new_status: string;
          expected_updated_at: string;
        };
        Returns: undefined;
      };
      set_event_registration: {
        Args: { event_id: string; member_id: string; new_status: string };
        Returns: undefined;
      };
      event_registrations: {
        Args: { event_id: string };
        Returns: {
          member_id: string;
          name: string;
          number: string;
          phone: string | null;
          status: string;
          requested_at: string;
        }[];
      };
      save_app_event: {
        Args: {
          event_data: Json;
          event_id?: string | null;
          expected_updated_at?: string | null;
        };
        Returns: string;
      };
      publish_app_event: {
        Args: {
          event_data: Json;
          event_id: string;
          expected_updated_at: string;
        };
        Returns: string;
      };
      update_member_profile: {
        Args: {
          target_member: string;
          full_name: string;
          phone_number: string | null;
          contact_name: string | null;
          contact_relationship: string | null;
          contact_phone: string | null;
          bio_text: string;
          expected_version: string;
          new_role?: "default" | "priority" | "manager" | "admin" | null;
        };
        Returns: undefined;
      };
      member_profile: {
        Args: { target_member: string };
        Returns: MemberProfile;
      };
      my_hike_history: { Args: Record<PropertyKey, never>; Returns: Json };
      hike_leaderboard: {
        Args: Record<PropertyKey, never>;
        Returns: { leaders: LeaderboardRow[]; self: LeaderboardRow | null };
      };
      app_account: { Args: Record<PropertyKey, never>; Returns: Json };
      complete_onboarding: {
        Args: {
          full_name: string;
          phone_number: string | null;
          contact_name: string;
          contact_relationship: string;
          contact_phone: string;
        };
        Returns: undefined;
      };
      delete_my_account: {
        Args: Record<PropertyKey, never>;
        Returns: undefined;
      };
      set_membership: {
        Args: {
          expires_on: string | null;
          member_id: string;
          new_status: string;
        };
        Returns: undefined;
      };
      update_my_profile: {
        Args: {
          full_name: string;
          phone_number: string | null;
          contact_name: string;
          contact_relationship: string;
          contact_phone: string;
        };
        Returns: undefined;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<
  keyof Database,
  "public"
>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const;
