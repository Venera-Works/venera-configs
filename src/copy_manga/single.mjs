export const bindings = {
    name: '"拷贝漫画"',
    mainKey: "'token'",
    initAccounts: '',
};

export class DeviceContext {
    get temporaryDevice() {
        return this.loadSetting('auto_clear_device_info') === true;
    }

    deviceIdentity() {
        if (!this.temporaryDevice) {
            return { deviceinfo: this.deviceinfo, device: this.device, pseudoid: this.pseudoid };
        }
        if (['_deviceinfo', '_device', '_pseudoid'].some(key => this.loadData(key) != null)) {
            this.clearDeviceInfo();
        }
        return {
            deviceinfo: CopyManga.generateDeviceInfo(),
            device: CopyManga.generateDevice(),
            pseudoid: CopyManga.generatePseudoid(),
        };
    }
}

export class Favorites {
    async favoriteStatus(ctx, id) {
        if (!ctx.token) return false;
        const data = await this.request(ctx, 'detail', '/api/v3/comic2/' + encodeURIComponent(id) + '/query');
        return data.results.collect != null;
    }

    favorites = {
        multiFolder: false,
        addOrDelFavorite: (comicId, folderId, isAdding) =>
            this.withDeviceContext(ctx => this.changeFavorite(ctx, comicId, isAdding)),
        loadComics: page => this.withDeviceContext(ctx => this.singleFavorites(ctx, page))
    }
}

export const accountSettings = () => ({
        auto_clear_device_info: {
            title: "每次操作使用临时设备信息",
            type: "switch",
            default: false
        },
});
