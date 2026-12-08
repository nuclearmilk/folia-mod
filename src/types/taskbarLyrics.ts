// src/types/taskbarLyrics.ts
// Shared types for the Windows native taskbar lyrics sidecar (taskbar-lyrics.exe --folia-ipc).

export type TaskbarLyricsCoverIconMode = 'start_button' | 'inline_left' | 'hidden';
export type TaskbarLyricsTextAlignment = 'center' | 'left' | 'right';
export type TaskbarLyricsColorStyle =
    | 'lyricon_dual'
    | 'taskbar_native'
    | 'monet_dynamic'
    | 'aurora_prism'
    | 'system_accent'
    | 'google_blue'
    | 'monet_lavender'
    | 'sage_mint'
    | 'sakura_rose'
    | 'warm_amber'
    | 'custom';

export interface TaskbarLyricsConfig {
    offset_ms: number;
    show_translation: boolean;
    show_track_fallback: boolean;
    show_when_idle: boolean;
    cover_icon_mode: TaskbarLyricsCoverIconMode;
    cover_click_through: boolean;
    start_cover_size: number;
    start_cover_offset_x: number;
    start_cover_offset_y: number;
    font_family: string;
    font_size: number;
    two_line_main_size: number;
    two_line_sub_size: number;
    max_width: number;
    alignment: 'auto' | 'left' | 'center' | 'right' | 'custom';
    text_alignment: TaskbarLyricsTextAlignment;
    attach_mode: 'overlay' | 'embedded';
    theme: 'auto' | 'dark' | 'light';
    color_style: TaskbarLyricsColorStyle;
    flow_gradient: boolean;
    dark_accent_hex: string;
    light_accent_hex: string;
    secondary_color_style: TaskbarLyricsColorStyle;
    secondary_flow_gradient: boolean;
    secondary_karaoke_sweep: boolean;
    secondary_dark_accent_hex: string;
    secondary_light_accent_hex: string;
    click_through: boolean;
    hide_when_paused_secs: number;
    fps: number;
}

export type TaskbarLyricsConfigPatch = Partial<TaskbarLyricsConfig>;

export interface TaskbarLyricsStatus {
    supported: boolean;
    available: boolean;
    enabled: boolean;
    running: boolean;
    config: TaskbarLyricsConfig | null;
    error: string | null;
}

export interface TaskbarLyricsTrackPayload {
    id: string;
    title: string;
    artist: string;
    album: string;
    cover_url?: string;
    cover_base64?: string;
}

export interface TaskbarLyricsStatePayload {
    playing: boolean;
    position_ms: number;
    duration_ms: number;
    offset_ms?: number;
    sampled_at_epoch_ms?: number;
    has_track: boolean;
    track?: TaskbarLyricsTrackPayload;
}

export interface TaskbarLyricsWordPayload {
    start_ms: number;
    end_ms: number;
    text: string;
}

export interface TaskbarLyricsLinePayload {
    start_ms: number;
    end_ms: number;
    text: string;
    translation?: string;
    words: TaskbarLyricsWordPayload[];
}

export interface TaskbarLyricsDataPayload {
    track_id?: string;
    is_synced: boolean;
    lines: TaskbarLyricsLinePayload[];
}

export interface TaskbarLyricsControlEvent {
    action: 'toggle_play_pause' | 'next' | 'previous' | 'play' | 'pause' | 'seek';
    positionMs?: number;
}
