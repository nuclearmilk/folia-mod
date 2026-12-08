// src/components/modal/settings/pages/desktop/TaskbarLyricsGroup.tsx
// Windows native taskbar lyrics settings group (rendered inside DesktopPage on Windows).

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type {
    TaskbarLyricsColorStyle,
    TaskbarLyricsConfigPatch,
    TaskbarLyricsCoverIconMode,
    TaskbarLyricsStatus,
    TaskbarLyricsTextAlignment,
} from '../../../../../types/taskbarLyrics';
import {
    Group,
    Reveal,
    Row,
    Segmented,
    Select,
    Status,
    Toggle,
    option,
    type SettingsGroupDef,
    type SettingsOptionDef,
} from '../../kit';

export const TASKBAR_LYRICS_GROUP: SettingsGroupDef = {
    id: 'taskbarLyrics',
    titleKey: 'options.taskbarLyricsGroup',
    electronOnly: true,
};

const O = {
    enabled: option(TASKBAR_LYRICS_GROUP, 'taskbarLyricsEnabled', 'options.taskbarLyricsEnabled'),
    showTranslation: option(TASKBAR_LYRICS_GROUP, 'taskbarLyricsShowTranslation', 'options.taskbarLyricsShowTranslation'),
    coverMode: option(TASKBAR_LYRICS_GROUP, 'taskbarLyricsCoverMode', 'options.taskbarLyricsCoverMode'),
    coverClickThrough: option(TASKBAR_LYRICS_GROUP, 'taskbarLyricsCoverClickThrough', 'options.taskbarLyricsCoverClickThrough'),
    clickThrough: option(TASKBAR_LYRICS_GROUP, 'taskbarLyricsClickThrough', 'options.taskbarLyricsClickThrough'),
    textAlignment: option(TASKBAR_LYRICS_GROUP, 'taskbarLyricsTextAlignment', 'options.taskbarLyricsTextAlignment'),
    colorStyle: option(TASKBAR_LYRICS_GROUP, 'taskbarLyricsColorStyle', 'options.taskbarLyricsColorStyle'),
    flowGradient: option(TASKBAR_LYRICS_GROUP, 'taskbarLyricsFlowGradient', 'options.taskbarLyricsFlowGradient'),
    secondaryColorStyle: option(TASKBAR_LYRICS_GROUP, 'taskbarLyricsSecondaryColorStyle', 'options.taskbarLyricsSecondaryColorStyle'),
    secondaryFlowGradient: option(TASKBAR_LYRICS_GROUP, 'taskbarLyricsSecondaryFlowGradient', 'options.taskbarLyricsSecondaryFlowGradient'),
    secondaryKaraokeSweep: option(TASKBAR_LYRICS_GROUP, 'taskbarLyricsSecondaryKaraokeSweep', 'options.taskbarLyricsSecondaryKaraokeSweep'),
};

export const TASKBAR_LYRICS_OPTIONS: SettingsOptionDef[] = Object.values(O);

const COLOR_STYLE_KEYS: Array<{ value: TaskbarLyricsColorStyle; labelKey: string }> = [
    { value: 'lyricon_dual', labelKey: 'options.taskbarLyricsColorLyriconDual' },
    { value: 'taskbar_native', labelKey: 'options.taskbarLyricsColorTaskbarNative' },
    { value: 'monet_dynamic', labelKey: 'options.taskbarLyricsColorMonetDynamic' },
    { value: 'aurora_prism', labelKey: 'options.taskbarLyricsColorAuroraPrism' },
    { value: 'system_accent', labelKey: 'options.taskbarLyricsColorSystemAccent' },
    { value: 'google_blue', labelKey: 'options.taskbarLyricsColorGoogleBlue' },
    { value: 'monet_lavender', labelKey: 'options.taskbarLyricsColorMonetLavender' },
    { value: 'sage_mint', labelKey: 'options.taskbarLyricsColorSageMint' },
    { value: 'sakura_rose', labelKey: 'options.taskbarLyricsColorSakuraRose' },
    { value: 'warm_amber', labelKey: 'options.taskbarLyricsColorWarmAmber' },
    { value: 'custom', labelKey: 'options.taskbarLyricsColorCustom' },
];

export const TaskbarLyricsGroup: React.FC = () => {
    const { t } = useTranslation();
    const [status, setStatus] = useState<TaskbarLyricsStatus | null>(null);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        if (!window.electron?.getTaskbarLyricsStatus) {
            return;
        }
        let cancelled = false;
        void window.electron.getTaskbarLyricsStatus()
            .then((next) => {
                if (!cancelled) setStatus(next);
            })
            .catch(() => {});
        const unsubscribe = window.electron.onTaskbarLyricsStatusChanged?.((next) => {
            if (!cancelled) setStatus(next);
        });
        return () => {
            cancelled = true;
            unsubscribe?.();
        };
    }, []);

    const handleToggleEnabled = useCallback(async (enabled: boolean) => {
        if (!window.electron?.setTaskbarLyricsEnabled) return;
        setBusy(true);
        try {
            const next = await window.electron.setTaskbarLyricsEnabled(enabled);
            setStatus(next);
        } finally {
            setBusy(false);
        }
    }, []);

    const updateConfig = useCallback((patch: TaskbarLyricsConfigPatch) => {
        if (!window.electron?.updateTaskbarLyricsConfig) return;
        void window.electron.updateTaskbarLyricsConfig(patch)
            .then((next) => setStatus(next))
            .catch(() => {});
    }, []);

    const colorOptions = useMemo(
        () => COLOR_STYLE_KEYS.map((item) => ({ value: item.value, label: t(item.labelKey) })),
        [t],
    );

    const coverModeOptions = useMemo(
        () => [
            { value: 'start_button', label: t('options.taskbarLyricsCoverStartButton') },
            { value: 'inline_left', label: t('options.taskbarLyricsCoverInlineLeft') },
            { value: 'hidden', label: t('options.taskbarLyricsCoverHidden') },
        ],
        [t],
    );

    const textAlignOptions = useMemo(
        () => [
            { value: 'left', label: t('options.taskbarLyricsAlignLeft') },
            { value: 'center', label: t('options.taskbarLyricsAlignCenter') },
            { value: 'right', label: t('options.taskbarLyricsAlignRight') },
        ],
        [t],
    );

    const cfg = status?.config;
    const enabled = Boolean(status?.enabled);
    const available = status ? status.available : true;

    const statusBadge = useMemo(() => {
        if (!status) return null;
        if (!status.available) {
            return <Status tone="error">{t('options.taskbarLyricsBinaryMissing')}</Status>;
        }
        if (status.error === 'already_running') {
            return <Status tone="warn">{t('options.taskbarLyricsAlreadyRunning')}</Status>;
        }
        if (status.error) {
            return <Status tone="error">{t('options.taskbarLyricsError', { reason: status.error })}</Status>;
        }
        if (status.enabled && status.running) {
            return <Status tone="ok">{t('options.taskbarLyricsRunning')}</Status>;
        }
        return null;
    }, [status, t]);

    return (
        <Group def={TASKBAR_LYRICS_GROUP}>
            <Row
                option={O.enabled}
                hint={t('options.taskbarLyricsEnabledDesc')}
                disabled={busy || (!enabled && !available)}
            >
                {statusBadge}
                <Toggle
                    checked={enabled}
                    disabled={busy || (!enabled && !available)}
                    onChange={(next) => void handleToggleEnabled(next)}
                />
            </Row>

            <Reveal when={enabled && Boolean(cfg)}>
                {cfg && (
                    <>
                        <Row sub option={O.showTranslation} hint={t('options.taskbarLyricsShowTranslationDesc')}>
                            <Toggle
                                checked={cfg.show_translation}
                                onChange={(checked) => updateConfig({ show_translation: checked })}
                            />
                        </Row>

                        <Row sub option={O.coverMode} hint={t('options.taskbarLyricsCoverModeDesc')}>
                            <Segmented
                                value={cfg.cover_icon_mode}
                                options={coverModeOptions}
                                onChange={(value) => updateConfig({ cover_icon_mode: value as TaskbarLyricsCoverIconMode })}
                            />
                        </Row>

                        <Reveal when={cfg.cover_icon_mode === 'start_button'}>
                            <Row
                                sub
                                option={O.coverClickThrough}
                                hint={t('options.taskbarLyricsCoverClickThroughDesc')}
                            >
                                <Toggle
                                    checked={cfg.cover_click_through}
                                    onChange={(checked) => updateConfig({ cover_click_through: checked })}
                                />
                            </Row>
                        </Reveal>

                        <Row sub option={O.clickThrough} hint={t('options.taskbarLyricsClickThroughDesc')}>
                            <Toggle
                                checked={cfg.click_through}
                                onChange={(checked) => updateConfig({ click_through: checked })}
                            />
                        </Row>

                        <Row sub option={O.textAlignment}>
                            <Segmented
                                value={cfg.text_alignment}
                                options={textAlignOptions}
                                onChange={(value) => updateConfig({ text_alignment: value as TaskbarLyricsTextAlignment })}
                            />
                        </Row>

                        <Row sub option={O.colorStyle}>
                            <Select
                                value={cfg.color_style}
                                options={colorOptions}
                                onChange={(value) => updateConfig({ color_style: value as TaskbarLyricsColorStyle })}
                            />
                        </Row>

                        <Row sub option={O.flowGradient}>
                            <Toggle
                                checked={cfg.flow_gradient}
                                onChange={(checked) => updateConfig({ flow_gradient: checked })}
                            />
                        </Row>

                        <Reveal when={cfg.show_translation}>
                            <Row sub option={O.secondaryColorStyle}>
                                <Select
                                    value={cfg.secondary_color_style}
                                    options={colorOptions}
                                    onChange={(value) => updateConfig({ secondary_color_style: value as TaskbarLyricsColorStyle })}
                                />
                            </Row>

                            <Row sub option={O.secondaryFlowGradient}>
                                <Toggle
                                    checked={cfg.secondary_flow_gradient}
                                    onChange={(checked) => updateConfig({ secondary_flow_gradient: checked })}
                                />
                            </Row>

                            <Row sub option={O.secondaryKaraokeSweep}>
                                <Toggle
                                    checked={cfg.secondary_karaoke_sweep}
                                    onChange={(checked) => updateConfig({ secondary_karaoke_sweep: checked })}
                                />
                            </Row>
                        </Reveal>

                        <Row sub notice={t('options.taskbarLyricsTrayTip')} />
                    </>
                )}
            </Reveal>
        </Group>
    );
};
