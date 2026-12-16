export class Settings {
    settings = {
        $COPY_help,
        favorites_ordering: {
            title: "收藏排序方式",
            type: "select",
            options: [
                {
                    value: '-datetime_updated',
                    text: '更新时间'
                },
                {
                    value: '-datetime_modifier',
                    text: '收藏时间'
                },
                {
                    value: '-datetime_browse',
                    text: '阅读时间'
                }
            ],
            default: '-datetime_updated',
        },
        region: {
            title: "CDN线路",
            type: "select",
            options: [
                {
                    value: "1",
                    text: '大陆线路'
                },
                {
                    value: "0",
                    text: '海外线路'
                },
            ],
            default: CopyManga.defaultCopyRegion,
        },
        image_quality: {
            title: "图片质量",
            type: "select",
            options: [
                {
                    value: '800',
                    text: '低 (800)'
                },
                {
                    value: '1200',
                    text: '中 (1200)'
                },
                {
                    value: '1500',
                    text: '高 (1500)'
                }
            ],
            default: CopyManga.defaultImageQuality,
        },
        search_api: {
            title: "搜索方式",
            type: "select",
            options: [
                {
                    value: 'baseAPI',
                    text: '基础API'
                },
                {
                    value: 'webAPI',
                    text: '网页端API'
                }
            ],
            default: 'baseAPI'
        },
        base_url: {
            title: "自定义 API 地址",
            type: "input",
            validator: CopyManga.apiHostPattern.source,
            default: CopyManga.defaultApiUrl,
        },
        clear_device_info: {
            title: "清除设备信息",
            type: "callback",
            buttonText: "清除信息",
            callback: async () => {
                this.clearDeviceInfo();
                UI.showMessage("已清除设备信息");
            }
        },
        refresh_api_url: {
            title: "刷新推荐 API 节点",
            type: "callback",
            buttonText: "刷新节点",
            callback: async () => {
                const pending = this.refreshAppApi();
                const seq = this._refreshAppApiSeq;
                const before = this.routeStamp();
                const startVersion = this._sessionVersion;
                let host;
                let failure;
                try {
                    host = await pending;
                } catch (error) {
                    // A failed discovery must not lock the user into an explicit preference.
                    if (startVersion !== this._sessionVersion || before !== this.routeStamp()) return;
                    if (!this.prefersRecommendedApi) throw error;
                    failure = error;
                }
                if (seq !== this._refreshAppApiSeq) return;

                const version = this._sessionVersion;
                const route = this.routeStamp();
                const currentDialog = () => seq === this._refreshAppApiSeq &&
                    version === this._sessionVersion && route === this.routeStamp();
                const custom = this.customApiHost;
                const current = this.apiHost;
                if (this.prefersRecommendedApi) {
                    const status = host ? "已使用推荐节点" : failure || "刷新推荐 API 节点失败";
                    const target = custom || CopyManga.defaultApiUrl;
                    UI.showDialog(
                        "推荐 API 节点",
                        `${status}\n当前节点：${current}\n切回节点：${target}`,
                        [
                            { text: "关闭", style: "text", callback: () => {} },
                            {
                                text: custom ? "切回自定义节点" : "恢复默认节点",
                                style: "filled",
                                callback: () => {
                                    if (!currentDialog()) return;
                                    this.deleteData("_prefer_recommended_api");
                                    this.invalidateSession();
                                    UI.showMessage('账号节点：' + this.accountApiUrl);
                                }
                            }
                        ]
                    );
                    return;
                }

                if (!host) {
                    UI.showMessage(`刷新推荐 API 节点失败，当前节点：${current}`);
                    return;
                }

                if (!custom) {
                    UI.showMessage('公开节点：' + current + '\n账号节点：' + CopyManga.defaultApiUrl);
                    return;
                }

                UI.showDialog(
                    "推荐 API 节点",
                    `当前节点：${current}\n推荐节点：${host}`,
                    [
                        { text: "保留当前节点", style: "text", callback: () => {} },
                        {
                            text: "使用推荐节点",
                            style: "filled",
                            callback: () => {
                                if (!currentDialog()) return;
                                this.saveData("_prefer_recommended_api", true);
                                this.invalidateSession();
                                UI.showMessage(`已使用推荐节点：${this.apiHost}`);
                            }
                        }
                    ]
                );
            }
        },
        $COPY_accountSettings,
    }
}
