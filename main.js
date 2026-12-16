import { SpecialPlaceData, SettlementData, FactionData, FactionActorData, OrganizationData, CityStructureData, OrganizationFeatureData } from "./data.js";
import { SettlementSheet, FactionSheet, FactionActorSheet, OrganizationSheet, CityStructureSheet, OrganizationFeatureSheet, SpecialPlaceSheet } from "./sheets.js";

function localizeIfKey(value) {
    if (typeof value === "string" && value.startsWith("KEXBORN.")) {
        return game.i18n.localize(value);
    }
    return value;
}

// --- БАЗА ЖАНРОВ ПО УМОЛЧАНИЮ ---
function getDefaultGenres() {
    return {
        "fantasy": {
            name: game.i18n.localize("KEXBORN.Genres.Fantasy"),
            default: true,
            categories: {
                "power": { label: game.i18n.localize("KEXBORN.Categories.Power"), default: true, hidden: false },
                "cult": { label: game.i18n.localize("KEXBORN.Categories.Cult"), default: true, hidden: false },
                "entertainment": { label: game.i18n.localize("KEXBORN.Categories.Entertainment"), default: true, hidden: false },
                "education": { label: game.i18n.localize("KEXBORN.Categories.Education"), default: true, hidden: false },
                "industry": { label: game.i18n.localize("KEXBORN.Categories.Industry"), default: true, hidden: false },
                "trade": { label: game.i18n.localize("KEXBORN.Categories.Trade"), default: true, hidden: false },
                "special": { label: game.i18n.localize("KEXBORN.Categories.Special"), default: true, hidden: false }
            }
        },
        "modern": {
            name: game.i18n.localize("KEXBORN.Genres.Modern"),
            default: true,
            categories: {
                "power": { label: game.i18n.localize("KEXBORN.Categories.Power"), default: true, hidden: false },
                "cult": { label: game.i18n.localize("KEXBORN.Categories.Cult"), default: true, hidden: false },
                "entertainment": { label: game.i18n.localize("KEXBORN.Categories.Entertainment"), default: true, hidden: false },
                "education": { label: game.i18n.localize("KEXBORN.Categories.EducationTech"), default: true, hidden: false },
                "industry": { label: game.i18n.localize("KEXBORN.Categories.Industry"), default: true, hidden: false },
                "trade": { label: game.i18n.localize("KEXBORN.Categories.Trade"), default: true, hidden: false },
                "military": { label: game.i18n.localize("KEXBORN.Categories.Military"), default: true, hidden: false },
                "special": { label: game.i18n.localize("KEXBORN.Categories.Special"), default: true, hidden: false }
            }
        },
        "scifi": {
            name: game.i18n.localize("KEXBORN.Genres.Scifi"),
            default: true,
            categories: {
                "power": { label: game.i18n.localize("KEXBORN.Categories.Power"), default: true, hidden: false },
                "cult": { label: game.i18n.localize("KEXBORN.Categories.Cult"), default: true, hidden: false },
                "entertainment": { label: game.i18n.localize("KEXBORN.Categories.Entertainment"), default: true, hidden: false },
                "education": { label: game.i18n.localize("KEXBORN.Categories.EducationTech"), default: true, hidden: false },
                "industry": { label: game.i18n.localize("KEXBORN.Categories.Industry"), default: true, hidden: false },
                "trade": { label: game.i18n.localize("KEXBORN.Categories.Trade"), default: true, hidden: false },
                "military": { label: game.i18n.localize("KEXBORN.Categories.Military"), default: true, hidden: false },
                "special": { label: game.i18n.localize("KEXBORN.Categories.Special"), default: true, hidden: false }
            }
        }
    };
}

// --- МИГРАЦИЯ ФРАКЦИЙ ИЗ ПРЕДМЕТОВ В АКТЕРЫ ---
async function migrateFactionsToActors() {
    if (!game.user.isGM) return;

    const existingBySourceId = new Map();
    const existingByName = new Map();

    for (const actor of game.actors.filter(a => a.type === "kexborn-world-manager.faction")) {
        const srcId = actor.getFlag("kexborn-world-manager", "migratedFromItemId");
        if (srcId) existingBySourceId.set(srcId, actor);
        existingByName.set(actor.name.trim().toLowerCase(), actor);
    }

    let createdCount = 0;
    let updatedSettlements = 0;

    const findOrCreateFactionActor = async (item) => {
        if (existingBySourceId.has(item.id)) return existingBySourceId.get(item.id);
        const normName = item.name.trim().toLowerCase();
        if (existingByName.has(normName)) return existingByName.get(normName);

        const created = await Actor.create({
            name: item.name,
            type: "kexborn-world-manager.faction",
            img: item.img,
            system: {
                description: item.system.description || "",
                npcs: foundry.utils.deepClone(item.system.npcs || [])
            },
            ownership: foundry.utils.deepClone(item.ownership || {}),
            flags: {
                "kexborn-world-manager": { migratedFromItemId: item.id }
            }
        });

        if (created) {
            createdCount++;
            existingBySourceId.set(item.id, created);
            existingByName.set(normName, created);
        }
        return created;
    };

    const worldFactionItems = game.items.filter(i => i.type === "kexborn-world-manager.faction");
    for (const item of worldFactionItems) {
        await findOrCreateFactionActor(item);
    }

    const settlements = game.actors.filter(a => a.type === "kexborn-world-manager.settlement");
    for (const settlement of settlements) {
        const legacyItems = settlement.items
            .filter(i => i.type === "kexborn-world-manager.faction")
            .sort((a, b) => (a.sort || 0) - (b.sort || 0));

        if (!legacyItems.length) continue;

        const currentFactions = foundry.utils.deepClone(settlement.system.factions || []);
        const idsToRemove = [];

        for (const embItem of legacyItems) {
            const factionActor = await findOrCreateFactionActor(embItem);
            if (!factionActor) continue;

            const inf = Math.max(0, Math.min(10, Number(embItem.system.influence) || 0));
            if (!currentFactions.some(f => f.uuid === factionActor.uuid)) {
                currentFactions.push({ uuid: factionActor.uuid, influence: inf });
            }
            idsToRemove.push(embItem.id);
        }

        if (idsToRemove.length > 0) {
            await settlement.update({ "system.factions": currentFactions });
            await settlement.deleteEmbeddedDocuments("Item", idsToRemove);
            updatedSettlements++;
        }
    }

    Object.values(ui.windows).forEach(app => {
        if (app.actor && app.actor.type === "kexborn-world-manager.settlement") app.render(false);
    });

    ui.notifications.info(game.i18n.format("KEXBORN.Migration.Success", {
        created: createdCount,
        settlements: updatedSettlements
    }));
}

// --- ОКНО ПОДТВЕРЖДЕНИЯ МИГРАЦИИ (ИЗ НАСТРОЕК) ---
class FactionMigrationApp extends FormApplication {
    render() {
        const title = game.i18n.localize("KEXBORN.Migration.Title");
        const content = `<p>${game.i18n.localize("KEXBORN.Migration.ConfirmText")}</p>`;
        const DialogV2 = foundry.applications?.api?.DialogV2;

        if (DialogV2) {
            DialogV2.confirm({
                window: { title },
                content,
                yes: {
                    label: game.i18n.localize("KEXBORN.Migration.RunButton"),
                    callback: () => migrateFactionsToActors()
                },
                no: {
                    label: game.i18n.localize("KEXBORN.Migration.CancelButton")
                },
                rejectClose: false
            });
        } else {
            Dialog.confirm({
                title,
                content,
                yes: () => migrateFactionsToActors()
            });
        }
        return this;
    }
}

// --- КЛАСС ОКНА НАСТРОЕК ЖАНРОВ ---
class GenreSettingsApp extends FormApplication {
    static get defaultOptions() {
        return foundry.utils.mergeObject(super.defaultOptions, {
            id: "kexborn-genres-menu",
            title: "KEXBORN.Settings.GenreMenuTitle",
            template: "modules/kexborn-world-manager/templates/genre-settings.html",
            width: 520, height: "auto", closeOnSubmit: true
        });
    }

    _normalizeGenres(rawGenres) {
        const defGenres = getDefaultGenres();
        const result = foundry.utils.isEmpty(rawGenres)
            ? foundry.utils.deepClone(defGenres)
            : foundry.utils.deepClone(rawGenres);

        delete result.activeTab;

        // Гарантируем наличие всех базовых жанров
        for (const gKey of Object.keys(defGenres)) {
            if (!result[gKey]) {
                result[gKey] = foundry.utils.deepClone(defGenres[gKey]);
            } else {
                result[gKey].name = defGenres[gKey].name;
                result[gKey].default = true;
            }
        }

        // Нормализуем базовые и пользовательские жанры и их категории
        for (const gKey of Object.keys(result)) {
            const genre = result[gKey];
            if (!genre || typeof genre !== "object") {
                delete result[gKey];
                continue;
            }

            const isDefaultGenre = Boolean(defGenres[gKey]);
            genre.default = isDefaultGenre;

            if (!isDefaultGenre) {
                genre.name = localizeIfKey(genre.name);
                if (!genre.name || !String(genre.name).trim()) {
                    genre.name = game.i18n.localize("KEXBORN.Genres.NewGenre");
                }
            }

            genre.categories = genre.categories || {};
            for (const cKey of Object.keys(genre.categories)) {
                const cat = genre.categories[cKey];
                if (!cat || typeof cat !== "object") {
                    delete genre.categories[cKey];
                    continue;
                }
                cat.label = localizeIfKey(cat.label);
                cat.default = (cat.default === true || cat.default === "true");
                cat.hidden = (cat.hidden === true || cat.hidden === "true");
            }
        }

        return result;
    }

    _extractGenresFromForm() {
        const flatData = this._getSubmitData();
        const expanded = foundry.utils.expandObject(flatData);
        return this._normalizeGenres(expanded);
    }

    _refreshSheets() {
        Object.values(ui.windows).forEach(app => {
            if (app.actor && app.actor.type === "kexborn-world-manager.settlement") app.render(false);
            if (app.item && app.item.type === "kexborn-world-manager.city-structure") app.render(false);
        });
    }

    getData() {
        const savedData = game.settings.get("kexborn-world-manager", "genresData");
        const genres = this._normalizeGenres(savedData);
        if (!this.activeTab || !genres[this.activeTab]) {
            this.activeTab = "fantasy";
        }
        return {
            genres,
            activeTab: this.activeTab
        };
    }

    activateListeners(html) {
        super.activateListeners(html);

        html.find('.genre-selector').change(ev => {
            this.activeTab = ev.target.value;
            html.find('.genre-tab').hide();
            html.find(`.genre-tab[data-tab="${this.activeTab}"]`).show();
        });

        html.find('.genre-name-input').on('input', ev => {
            const genreId = $(ev.currentTarget).data("genre");
            const val = ev.target.value.trim() || game.i18n.localize("KEXBORN.Genres.NewGenre");
            html.find(`.genre-selector option[value="${genreId}"]`).text(val);
        });

        html.find('.add-genre').click(async ev => {
            ev.preventDefault();
            const savedData = this._extractGenresFromForm();
            const newGenreId = `custom_genre_${foundry.utils.randomID(6)}`;

            savedData[newGenreId] = {
                name: game.i18n.localize("KEXBORN.Genres.NewGenre"),
                default: false,
                categories: {
                    "special": {
                        label: game.i18n.localize("KEXBORN.Categories.Special"),
                        default: true,
                        hidden: false
                    }
                }
            };

            this.activeTab = newGenreId;
            await game.settings.set("kexborn-world-manager", "genresData", savedData);
            this._refreshSheets();
            this.render(true);
        });

        html.find('.delete-genre').click(async ev => {
            ev.preventDefault();
            const genreId = $(ev.currentTarget).data("genre");

            const doDelete = async () => {
                const savedData = this._extractGenresFromForm();
                if (savedData[genreId] && !savedData[genreId].default) {
                    delete savedData[genreId];
                    this.activeTab = "fantasy";
                    await game.settings.set("kexborn-world-manager", "genresData", savedData);
                    this._refreshSheets();
                    this.render(true);
                }
            };

            const title = game.i18n.localize("KEXBORN.UI.Tooltips.DeleteGenre");
            const content = `<p>${game.i18n.localize("KEXBORN.UI.Tooltips.DeleteGenreConfirm")}</p>`;
            const DialogV2 = foundry.applications?.api?.DialogV2;

            if (DialogV2) {
                DialogV2.confirm({
                    window: { title },
                    content,
                    yes: { callback: () => doDelete() },
                    rejectClose: false
                });
            } else {
                Dialog.confirm({
                    title,
                    content,
                    yes: () => doDelete()
                });
            }
        });

        html.find('.toggle-hide').click(async ev => {
            ev.preventDefault();
            const btn = $(ev.currentTarget);
            const hiddenInput = btn.siblings('.hidden-flag');
            const isHidden = hiddenInput.val() === "true";
            hiddenInput.val(!isHidden ? "true" : "false");
            
            if (!isHidden) {
                btn.find('i').removeClass('fa-eye').addClass('fa-eye-slash').css("color", "#ff6b6b");
                btn.attr("title", game.i18n.localize("KEXBORN.UI.Tooltips.Show"));
            } else {
                btn.find('i').removeClass('fa-eye-slash').addClass('fa-eye').css("color", "#4a5");
                btn.attr("title", game.i18n.localize("KEXBORN.UI.Tooltips.Hide"));
            }
        });

        html.find('.add-cat').click(async ev => {
            ev.preventDefault();
            const genreId = $(ev.currentTarget).data("genre");
            this.activeTab = genreId;
            const savedData = this._extractGenresFromForm();
            
            const newCatId = `custom_${foundry.utils.randomID(6)}`;
            savedData[genreId].categories[newCatId] = {
                label: game.i18n.localize("KEXBORN.Categories.NewCategory"),
                default: false,
                hidden: false
            };
            
            await game.settings.set("kexborn-world-manager", "genresData", savedData);
            this._refreshSheets();
            this.render(true);
        });

        html.find('.delete-cat').click(async ev => {
            ev.preventDefault();
            const genreId = $(ev.currentTarget).data("genre");
            const catId = $(ev.currentTarget).data("category");
            this.activeTab = genreId;
            const savedData = this._extractGenresFromForm();
            
            if (savedData[genreId]?.categories) {
                delete savedData[genreId].categories[catId];
            }
            await game.settings.set("kexborn-world-manager", "genresData", savedData);
            this._refreshSheets();
            this.render(true);
        });
    }

    async _updateObject(event, formData) {
        const expanded = this._normalizeGenres(foundry.utils.expandObject(formData));
        await game.settings.set("kexborn-world-manager", "genresData", expanded);
        this._refreshSheets();
    }
}

Hooks.once("init", function() {
    console.log("Kexborn World Manager | Инициализация для Foundry v13+...");

    game.settings.register("kexborn-world-manager", "theme", {
        name: "KEXBORN.Settings.ThemeName",
        hint: "KEXBORN.Settings.ThemeHint",
        scope: "world",      
        config: true,        
        type: String,
        choices: {
            "dnd": "KEXBORN.Settings.ThemeDND",
            "dnd-dark": "KEXBORN.Settings.ThemeDNDDark",
            "dark": "KEXBORN.Settings.ThemeDark",
            "scifi-light-blue": "KEXBORN.Settings.ThemeScifiLightBlue",
            "scifi-dark-blue": "KEXBORN.Settings.ThemeScifiDarkBlue",
            "scifi-red": "KEXBORN.Settings.ThemeScifiRed",
            "scifi-green": "KEXBORN.Settings.ThemeScifiGreen",
            "scifi-orange": "KEXBORN.Settings.ThemeScifiOrange",
            "scifi-violet": "KEXBORN.Settings.ThemeScifiViolet",
            "scifi-grey": "KEXBORN.Settings.ThemeScifiGrey",
            "universal": "KEXBORN.Settings.ThemeUniversal",
            "universal-dark": "KEXBORN.Settings.ThemeUniversalDark"
        },
        default: "dnd",      
        onChange: () => {
            Object.values(ui.windows).forEach(app => app.render(false));
        }
    });

    game.settings.register("kexborn-world-manager", "infraView", {
        name: "KEXBORN.Settings.InfraViewName",
        hint: "KEXBORN.Settings.InfraViewHint",
        scope: "world",
        config: true,
        type: String,
        choices: {
            "list": "KEXBORN.Settings.InfraViewList",
            "tree": "KEXBORN.Settings.InfraViewTree"
        },
        default: "tree",
        onChange: () => {
            Object.values(ui.windows).forEach(app => {
                if (app.actor && app.actor.type === "kexborn-world-manager.settlement") app.render(false);
            });
        }
    });

    CONFIG.Actor.dataModels["kexborn-world-manager.special-place"] = SpecialPlaceData;
    CONFIG.Actor.dataModels["kexborn-world-manager.settlement"] = SettlementData;
    CONFIG.Actor.dataModels["kexborn-world-manager.organization"] = OrganizationData;
    CONFIG.Actor.dataModels["kexborn-world-manager.faction"] = FactionActorData;

    CONFIG.Item.dataModels["kexborn-world-manager.faction"] = FactionData;
    CONFIG.Item.dataModels["kexborn-world-manager.city-structure"] = CityStructureData;
    CONFIG.Item.dataModels["kexborn-world-manager.organization-feature"] = OrganizationFeatureData;
    
    const DocSheetConfig = foundry.applications.apps.DocumentSheetConfig;

    DocSheetConfig.registerSheet(Actor, "kexborn-world-manager", SettlementSheet, { types: ["kexborn-world-manager.settlement"], makeDefault: true });
    DocSheetConfig.registerSheet(Actor, "kexborn-world-manager", OrganizationSheet, { types: ["kexborn-world-manager.organization"], makeDefault: true });
    DocSheetConfig.registerSheet(Actor, "kexborn-world-manager", SpecialPlaceSheet, { types: ["kexborn-world-manager.special-place"], makeDefault: true });
    DocSheetConfig.registerSheet(Actor, "kexborn-world-manager", FactionActorSheet, { types: ["kexborn-world-manager.faction"], makeDefault: true });
    
    DocSheetConfig.registerSheet(Item, "kexborn-world-manager", FactionSheet, { types: ["kexborn-world-manager.faction"], makeDefault: true });
    DocSheetConfig.registerSheet(Item, "kexborn-world-manager", CityStructureSheet, { types: ["kexborn-world-manager.city-structure"], makeDefault: true });
    DocSheetConfig.registerSheet(Item, "kexborn-world-manager", OrganizationFeatureSheet, { types: ["kexborn-world-manager.organization-feature"], makeDefault: true });

    game.settings.register("kexborn-world-manager", "enableNpcsTab", {
        name: "KEXBORN.Settings.EnableNpcsTabName", hint: "KEXBORN.Settings.EnableNpcsTabHint",
        scope: "world", config: true, type: Boolean, default: true
    });
    
    game.settings.register("kexborn-world-manager", "enableInfraTab", {
        name: "KEXBORN.Settings.EnableInfraTabName", hint: "KEXBORN.Settings.EnableInfraTabHint",
        scope: "world", config: true, type: Boolean, default: true
    });
    
    game.settings.register("kexborn-world-manager", "showSettlementStats", {
        name: "KEXBORN.Settings.ShowSettlementStatsName", 
        hint: "KEXBORN.Settings.ShowSettlementStatsHint",
        scope: "world", 
        config: true, 
        type: Boolean, 
        default: true,
        onChange: () => {
            Object.values(ui.windows).forEach(app => {
                if (app.actor && app.actor.type === "kexborn-world-manager.settlement") app.render(false);
            });
        }
    });

    game.settings.register("kexborn-world-manager", "enableInfluenceTab", {
        name: "KEXBORN.Settings.EnableInfluenceTabName", hint: "KEXBORN.Settings.EnableInfluenceTabHint",
        scope: "world", config: true, type: Boolean, default: true
    });

    game.settings.registerMenu("kexborn-world-manager", "genreMenu", {
        name: "KEXBORN.Settings.GenreMenuName",
        label: "KEXBORN.Settings.GenreMenuLabel", 
        hint: "KEXBORN.Settings.GenreMenuHint",
        icon: "fas fa-cogs",
        type: GenreSettingsApp,
        restricted: true 
    });

    game.settings.registerMenu("kexborn-world-manager", "migrateFactionsMenu", {
        name: "KEXBORN.Migration.MenuName",
        label: "KEXBORN.Migration.MenuLabel",
        hint: "KEXBORN.Migration.MenuHint",
        icon: "fas fa-exchange-alt",
        type: FactionMigrationApp,
        restricted: true
    });

    // ВАЖНО: default: {} чтобы переводы не сохранялись сырыми ключами до загрузки i18n
    game.settings.register("kexborn-world-manager", "genresData", {
        scope: "world", config: false, type: Object, default: {}
    });
});

// Инфоблок с версией модуля, почтой и Boosty в окне настроек
// Инфоблок с версией модуля, почтой, Boosty и ссылкой на README_LANGUAGES.txt в окне настроек
Hooks.on("renderSettingsConfig", (app, html) => {
    const root = html instanceof HTMLElement ? html : html[0];
    if (!root || root.querySelector(".kbm-settings-info")) return;

    const moduleData = game.modules.get("kexborn-world-manager");
    const version = moduleData?.version || "1.0.4";
    const readmeUrl = foundry.utils.getRoute
        ? foundry.utils.getRoute("modules/kexborn-world-manager/README_LANGUAGES.txt")
        : "modules/kexborn-world-manager/README_LANGUAGES.txt";

    const infoBox = document.createElement("div");
    infoBox.className = "kbm-settings-info";
    infoBox.style.cssText = "padding: 10px 12px; margin: 6px 0 12px 0; border: 1px solid rgba(128, 128, 128, 0.4); border-radius: 6px; background: rgba(128, 128, 128, 0.12); font-size: 13px; line-height: 1.5;";
    infoBox.innerHTML = `
        <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; padding-bottom: 6px; border-bottom: 1px solid rgba(128, 128, 128, 0.25);">
            <strong style="font-size: 14px;">Kexborn World Manager</strong>
            <span style="padding: 2px 8px; border-radius: 4px; background: rgba(128, 128, 128, 0.25); font-weight: bold; font-size: 12px;">${game.i18n.localize("KEXBORN.Settings.ModuleVersion")}: v${version}</span>
        </div>
        <div style="display: flex; flex-direction: column; gap: 4px;">
            <div>
                <i class="fas fa-envelope" style="width: 18px; text-align: center;"></i>
                <a href="mailto:kexborn@mail.ru" style="font-weight: bold; text-decoration: underline;">kexborn@mail.ru</a>
                — ${game.i18n.localize("KEXBORN.Settings.FeedbackLabel")}
            </div>
            <div>
                <i class="fas fa-heart" style="width: 18px; text-align: center; color: #f15f2c;"></i>
                <a href="https://boosty.to/kexborn" target="_blank" rel="noopener noreferrer" style="font-weight: bold; text-decoration: underline;">https://boosty.to/kexborn</a>
                — ${game.i18n.localize("KEXBORN.Settings.BoostyLabel")}
            </div>
        </div>
        <div style="margin-top: 8px; padding-top: 8px; border-top: 1px dashed rgba(128, 128, 128, 0.35);">
            <a href="${readmeUrl}" target="_blank" rel="noopener noreferrer" style="display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 4px; border: 1px solid rgba(128, 128, 128, 0.5); background: rgba(128, 128, 128, 0.2); color: inherit; text-decoration: none; font-weight: bold; font-size: 12px;">
                <i class="fas fa-globe"></i>
                Additional Languages (DE, FR, ES, IT, PT, PL, JA, ZH) — README
            </a>
        </div>
    `;

    const section = root.querySelector(
        'section[data-category="kexborn-world-manager"], section[data-tab="kexborn-world-manager"], .category[data-category="kexborn-world-manager"]'
    );
    if (section) {
        const header = section.querySelector("h2, h3, .module-header");
        if (header) header.after(infoBox);
        else section.prepend(infoBox);
        return;
    }

    const firstControl = root.querySelector(
        '[name^="kexborn-world-manager."], [data-setting-id^="kexborn-world-manager."], button[data-key^="kexborn-world-manager."]'
    );
    const firstGroup = firstControl?.closest(".form-group");
    if (firstGroup) {
        firstGroup.before(infoBox);
    }
});

function refreshLinkedSettlements(actor) {
    if (actor.type === "kexborn-world-manager.organization") {
        Object.values(ui.windows).forEach(app => {
            if (app.actor && app.actor.type === "kexborn-world-manager.settlement") {
                const orgs = app.actor.system.organizations || [];
                if (orgs.includes(actor.uuid)) app.render(false); 
            }
        });
    } else if (actor.type === "kexborn-world-manager.faction") {
        Object.values(ui.windows).forEach(app => {
            if (app.actor && app.actor.type === "kexborn-world-manager.settlement") {
                const factions = app.actor.system.factions || [];
                if (factions.some(f => f.uuid === actor.uuid)) app.render(false);
            }
        });
    }
}

Hooks.on("updateActor", (actor) => refreshLinkedSettlements(actor));
Hooks.on("deleteActor", (actor) => refreshLinkedSettlements(actor));

// Обновляем открытые листы поселений при редактировании сооружений в мире
Hooks.on("updateItem", (item) => {
    if (item.type === "kexborn-world-manager.city-structure" && !item.parent) {
        Object.values(ui.windows).forEach(app => {
            if (app.actor && app.actor.type === "kexborn-world-manager.settlement") app.render(false);
        });
    }
});