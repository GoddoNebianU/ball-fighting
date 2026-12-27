/**
 * Tiny two-language dictionary for every user-facing string.
 *
 * An explicit choice overrides the preferred browser language and is
 * mirrored onto `document.documentElement.lang`, so both the UI and assistive
 * technology agree on the current language.
 */

export const LANGUAGES = ["en", "zh"] as const;
export type Language = (typeof LANGUAGES)[number];

const STORAGE_KEY = "bf_language";

const en = {
  "meta.title": "Ball Fighting · Multiplayer Arena",
  "meta.description":
    "Battle across two islands in free-for-all, team deathmatch and co-op zombie survival.",
  "meta.appLabel": "Ball Fighting",
  "meta.srSummary":
    "Ball Fighting. WASD to move, mouse to aim, left click to attack, Space to block.",

  "lang.en": "EN",
  "lang.zh": "中文",

  "common.cancel": "Cancel",
  "common.confirm": "OK",
  "common.ok": "OK",
  "common.save": "Save",
  "common.done": "Done",
  "common.back": "Back",
  "common.leave": "Leave",
  "common.join": "Join",

  "status.waiting": "Waiting",
  "status.countdown": "Countdown",
  "status.playing": "Playing",
  "status.finished": "Finished",
  "status.online": "Server online",
  "status.connecting": "Connecting to server…",
  "status.offline": "Offline · tap to reconnect",
  "banner.connecting": "Connecting to multiplayer server…",
  "banner.disconnected": "Disconnected · reconnecting · tap to retry",

  "lobby.titleTop": "BALL",
  "lobby.skin": "Choose skin",
  "skin.classic": "Classic",
  "skin.cat": "Cat",
  "skin.bunny": "Bunny",
  "skin.bear": "Bear",
  "skin.mage": "Fire Mage",
  "mage.elite": "{name} defeated the titan · Shield + full mana",
  "mage.help":
    "Press 1–3 or tap Swap. Release Fireball to detonate at your aim point. Magic Missile fires three homing shots. Fire Bolt fires one small fireball. All share regenerating mana.",
  "mage.hint": "Fire Mage · 3 slots · 100 MP · +10/s",
  "mage.mana": "{n} MP",
  "mage.fireball": "Release to lob over cover and explode at the target.",
  "mage.missile": "Fire three homing missiles in succession.",
  "mage.bolt": "Launch one small fireball.",
  "weapon.9.name": "Fireball",
  "weapon.9.short": "Fireball",
  "weapon.10.name": "Magic Missile",
  "weapon.10.short": "Missiles",
  "weapon.11.name": "Fire Bolt",
  "weapon.11.short": "Fire Bolt",
  "rules.ffa":
    "First to {kills} kills wins. If time runs out, the most kills wins.",
  "rules.team":
    "First team to {kills} kills wins. Teammates cannot hurt each other.",
  "rules.zombie":
    "Defend the east bridgehead together. Clear all 15 waves in eight minutes before time runs out. Each breach costs 10% of base health. Respawn in 3s.",
  "mode.ffa": "Free-for-all",
  "mode.team": "Team deathmatch",
  "mode.zombie": "Zombie Survival",
  "map.strait": "Ember Strait",
  "createRoom.mode": "Game mode",
  "createRoom.map": "Map",
  "help.keyUse": "E",
  "help.use": "Enter or exit a vehicle.",
  "help.keyUpgrade": "F",
  "help.upgrade": "Open a striped stall. Grenades fire on release.",
  "help.keyScores": "Tab",
  "help.scores": "Scoreboard",
  "weapon.5.name": "Katana",
  "weapon.5.short": "Katana",
  "weapon.6.name": "Grenade launcher",
  "weapon.6.short": "Launcher",
  "weapon.7.name": "Tank cannon",
  "weapon.7.short": "Cannon",
  "weapon.8.name": "Vehicle ram",
  "weapon.8.short": "Ram",

  "vehicle.buggy": "Buggy",
  "vehicle.tank": "Tank",
  "vehicle.horse": "Horse",
  "vehicle.heli": "Helicopter",

  "monster.starSpawn": "Star Spawn",
  "monster.deepOne": "Deep One",
  "monster.shoggoth": "Shoggoth",
  "monster.nightgaunt": "Nightgaunt",
  "monster.elderThing": "Elder Thing",

  "shop.title": "Trading post",
  "shop.gold": "{gold} gold",
  "shop.buy": "Buy",
  "shop.maxed": "Maxed",
  "shop.active": "Active",
  "shop.level": "Lv {level}/{max}",
  "shop.needExitVehicle": "Exit your current vehicle first",
  "shop.damage.name": "Damage boost",
  "shop.damage.desc": "+20% weapon damage",
  "shop.vitality.name": "Max health",
  "shop.vitality.desc": "+25 max HP and heal 25 HP",
  "shop.skills": "Abilities",
  "shop.gear": "Upgrades",
  "shop.categories":
    "All vehicles (34)|01–06  Lane control|07–12  Mobility|13–18  Fire support|19–24  Defense|25–30  Logistics",
  "rig.action": "Fire",
  "radar.roles": "Hood|Run|Cop|Chef|Spit|Boss",
  "shop.rides": "Vehicles",
  "shop.barrage.name": "Rolling barrage",
  "shop.barrage.desc":
    "Weapon 6 · Your next grenade calls five staggered explosions.",
  "shop.storm.name": "Chain lightning",
  "shop.storm.desc":
    "Block to mark up to 3 nearby enemies. No targets, no charge spent.",
  "shop.shield.name": "Energy shield",
  "shop.shield.desc": "Refill to 50 shield. Absorbs damage before HP.",
  "shop.frenzy.name": "Overdrive",
  "shop.frenzy.desc": "40% shorter cooldown for 8 personal attacks.",
  "shop.bonus.name": "+20 gold",
  "hud.elite": "{name} defeated the titan · Shield + barrage",
  "hud.climb": "Climb",
  "hud.descend": "Descend",
  "touch.release": "Release",
  "touch.cancel": "Cancel",
  "hud.shield": "Shield {n}",
  "hud.frenzy": "Boost ×{n}",
  "hud.barrage": "6 ✹ ×{n}",
  "hud.storm": "Block ϟ ×{n}",
  "hud.houseSearched": "House loot · {name} +{gold} gold · {reward}",
  "touch.throwHint":
    "Drag to aim. Release to throw. Drag to × to cancel. Use E at the yellow ladder to climb or descend.",
  "hud.throwHint": "Hold to aim, release to throw. Right-click to cancel.",
  "shop.buggy.name": "Buggy",
  "shop.rigPlow.name": "V-plow",
  "shop.rigPlow.desc": "Split enemies to either side for 3s",
  "shop.rigRoller.name": "Road roller",
  "shop.rigRoller.desc": "Drive straight for 200, then stun",
  "shop.rigFork.name": "Forklift",
  "shop.rigFork.desc": "Scoop a light monster, fire again to toss",
  "shop.rigTow.name": "Tow truck",
  "shop.rigTow.desc": "Winch an empty vehicle within 280 · 2 seats",
  "shop.rigBrush.name": "Sweeper",
  "shop.rigBrush.desc": "Aim left or right to sweep a lane",
  "shop.rigHammer.name": "Pile driver",
  "shop.rigHammer.desc": "Slam and interrupt after 1s",
  "shop.rigHopper.name": "Spring buggy",
  "shop.rigHopper.desc": "Vault low cover toward your aim",
  "shop.rigDrifter.name": "Drift trike",
  "shop.rigDrifter.desc": "At speed, swing the tail into pursuers",
  "shop.rigJet.name": "Jet sled",
  "shop.rigJet.desc": "Blast backward twice before cooling",
  "shop.rigRescue.name": "Evac crawler",
  "shop.rigRescue.desc": "Recover a fallen ally for mobile respawn · 2 seats",
  "shop.rigCable.name": "Cable car",
  "shop.rigCable.desc": "Mark two stops then shuttle between them · 2 seats",
  "shop.rigHover.name": "Hovercraft",
  "shop.rigHover.desc": "Cross the channel from either bank · 2 seats",
  "shop.rigMortar.name": "Mortar",
  "shop.rigMortar.desc": "Shell a point 300 ahead after 1.3s",
  "shop.rigBroadside.name": "Broadside",
  "shop.rigBroadside.desc": "Aim sideways for a rolling volley · 2 seats",
  "shop.rigRail.name": "Railgun",
  "shop.rigRail.desc": "Charge a piercing shot with damage falloff",
  "shop.rigFlame.name": "Flamethrower",
  "shop.rigFlame.desc": "Spray fire and leave burning ground",
  "shop.rigArc.name": "Arc truck",
  "shop.rigArc.desc": "Link two monsters and shock the line",
  "shop.rigSaw.name": "Saw car",
  "shop.rigSaw.desc": "Throw a saw and steer its return path",
  "shop.rigShield.name": "Bulwark",
  "shop.rigShield.desc": "Absorb 120 frontal damage · 2 seats",
  "shop.rigNet.name": "Net layer",
  "shop.rigNet.desc": "Snare enemies crossing your trail",
  "shop.rigWater.name": "Fire engine",
  "shop.rigWater.desc": "Push and extinguish fires, refill at the river",
  "shop.rigMagnet.name": "Bomb catcher",
  "shop.rigMagnet.desc": "Catch a grenade, fire to return before detonation",
  "shop.rigBarrier.name": "Barricade",
  "shop.rigBarrier.desc": "Deploy a bullet screen for 6s",
  "shop.rigHive.name": "Interceptor",
  "shop.rigHive.desc": "Launch three anti-monster interceptors",
  "shop.rigMedic.name": "Ambulance",
  "shop.rigMedic.desc": "Heal the nearest wounded ally over 3s · 2 seats",
  "shop.rigWeld.name": "Welder",
  "shop.rigWeld.desc": "Spend one gold to repair 12 allied hull HP",
  "shop.rigSupply.name": "Supply truck",
  "shop.rigSupply.desc": "Collect nearby health kits and launch them",
  "shop.rigLure.name": "Decoy",
  "shop.rigLure.desc": "Distract nearby regular zombies",
  "shop.rigRadar.name": "Radar",
  "shop.rigRadar.desc": "Reveal the next three lane spawns",
  "shop.rigSalvage.name": "Recycler",
  "shop.rigSalvage.desc": "Vacuum coins, fire at a shop to share",

  "shop.buggy.desc": "Two seats. Fast and agile.",
  "shop.horse.name": "Horse",
  "shop.horse.desc": "Agile single mount with low durability.",
  "shop.tank.name": "Tank",
  "shop.tank.desc": "Heavy armor. The driver fires the cannon.",
  "shop.heli.name": "Helicopter",
  "shop.heli.desc": "Two seats. Fly over cover for 12s. Land to refuel.",

  "lobby.titleBottom": "FIGHT",
  "lobby.nameLabel": "Your name",
  "lobby.rename": "Rename",
  "lobby.quickMatch": "Quick match",
  "lobby.createRoom": "Create room",
  "lobby.findRoom": "Find room",
  "lobby.aiNote": "Not enough players? AI fills empty seats.",
  "lobby.help": "How to play",
  "lobby.settings": "Settings",

  "roomList.title": "Rooms",
  "roomList.refresh": "Refresh",
  "roomList.loading": "Loading rooms…",
  "roomList.meta": "{count} open · refreshes every 2s",
  "roomList.emptyTitle": "No open rooms right now",
  "roomList.emptyHint": "Create a room, or jump straight in.",
  "roomList.pleaseWait": "Please wait.",
  "roomList.escBack": "Esc back",
  "roomList.join": "Join",
  "roomList.full": "Full",
  "roomList.open": "Open",
  "roomList.inProgress": "In progress",
  "roomList.takeOverAi": "Take over AI",
  "roomList.password": "Password",
  "roomList.showing": "Showing {visible} of {total} rooms",
  "roomList.players": "{current}/{max} players",
  "roomList.untitled": "Untitled room",
  "roomList.defaultName": "{name}'s Arena",
  "roomList.newRoom": "New room",

  "waiting.lineup": "Lineup",
  "waiting.openSeat": "Open seat",
  "waiting.aiFills": "AI fills",
  "waiting.notShown": "{count} more players not shown",
  "waiting.start": "Start",
  "waiting.playAgain": "Play again",
  "waiting.waitingHost": "Waiting for host to start",
  "waiting.waitingNext": "Waiting for host to start the next round",
  "waiting.invite": "Invite friends",
  "waiting.takeoverOn": "AI takeover: on",
  "waiting.takeoverOff": "AI takeover: off",

  "badge.host": "Host",
  "badge.ai": "AI {number} · {difficulty}",
  "badge.offline": "Offline",
  "badge.you": "You",

  "ai.easy": "Easy",
  "ai.normal": "Normal",
  "ai.hard": "Hard",

  "chat.title": "Chat",
  "chat.emptyTitle": "No messages yet.",
  "chat.emptyHint": "Say hi so your teammates know you're here.",
  "chat.placeholder": "Say something, press Enter to send",
  "chat.waitingConnection": "Waiting for connection…",
  "chat.send": "Send",
  "chat.aria": "Chat message",
  "countdown.start": "Go",

  "closeReason.server_shutdown": "The server closed the room",
  "closeReason.empty": "The room is empty and closed automatically",
  "closeReason.default": "The room has closed",

  "roomError.room_full": "This room is full",
  "roomError.wrong_password": "Wrong room password",
  "roomError.room_not_found": "This room does not exist or has closed",
  "roomError.already_in_room": "You're already in a room",
  "roomError.game_already_started": "The match has already started",
  "roomError.not_in_room": "You're not in a room",
  "roomError.not_host": "Only the host can do this",
  "roomError.invalid_request": "Invalid request, please try again",

  "toast.enteringMatch": "Entering the match…",
  "toast.lastRoundEnded":
    "Last round ended. Waiting for the host to start a new one.",
  "toast.joiningInvited": "Joining the invited room…",
  "toast.restoringRoom": "Trying to restore your last room…",
  "toast.roomCreated": 'Room "{name}" created',
  "toast.joinedRoom": 'Joined "{name}"',
  "toast.restoredRoom": 'Reconnected to "{name}"',
  "toast.playerJoined": "{name} joined the room",
  "toast.playerLeft": "{name} left the room",
  "toast.networkReconnected": "Reconnected",
  "toast.lookingForRoom": "Looking for a joinable room…",
  "toast.joiningRoom": 'Joining "{name}"…',
  "toast.noRoomsCreating": "No joinable rooms. Choose a mode to create one.",
  "toast.creatingRoom": "Creating room…",
  "toast.inviteMissing": "The invited room does not exist or has closed",
  "toast.inviteCopied": "Invite link copied. Send it to a friend.",
  "toast.notConnectedRetry": "Not connected to the server yet. Try again.",
  "toast.notConnected": "Not connected to the server",
  "toast.hostOnlyStart": "Only the host can do this",
  "toast.needOnePlayer": "At least one player is needed to start",
  "toast.startingGame": "Starting the match…",
  "toast.leftRoom": "Left the room",
  "toast.nameRequired": "Your name can't be empty",
  "toast.nameUpdated": "Name updated",
  "toast.roomsRefreshing": "Refreshing rooms…",
  "toast.matchLoadFailed": "Couldn't load the match. Try again.",
  "toast.shareTitle": "Ball Fighting",
  "toast.shareText": 'Come play Ball Fighting in "{name}"!',

  "dialogs.promptHint": "Enter to confirm · Esc to cancel",
  "dialogs.errorRequired": "This can't be empty",
  "dialogs.errorPassword": "Enter the password",
  "rename.title": "Rename player",
  "rename.label": "Player name",
  "password.title": "Password required",
  "password.label": 'Join "{name}"',
  "leave.title": "Leave room",
  "leave.message":
    "Leaving clears your current room session. Are you sure you want to leave?",
  "leave.stay": "Stay",

  "createRoom.title": "Create room",
  "createRoom.name": "Room name",
  "createRoom.maxPlayers": "Max players",
  "createRoom.playersOption": "{count} players",
  "createRoom.aiDifficulty": "AI difficulty",
  "createRoom.takeover":
    "Allow mid-match AI takeover and refill vacated slots with AI",
  "createRoom.password": "Room password (optional)",
  "createRoom.passwordPlaceholder": "Leave blank for no password",
  "createRoom.hint": "Empty seats are filled by AI at kickoff.",
  "createRoom.create": "Create room",
  "roomSettings.title": "Room settings",
  "roomSettings.takeover":
    "Allow mid-match AI takeover and refill vacated slots with AI",
  "roomSettings.teams": "Teams",
  "roomSettings.red": "Red",
  "roomSettings.blue": "Blue",
  "roomSettings.bothTeams": "Keep at least one player on each team.",
  "invite.title": "Invite friends",
  "invite.linkAria": "Invite link",
  "invite.copy": "Copy link",
  "invite.copied": "Copied",
  "invite.copyManually": "Copy manually",
  "invite.hint": "Send the link to a friend. It opens straight into this room.",
  "settings.title": "Settings",
  "settings.sound": "Master volume",
  "settings.music": "Music",
  "settings.language": "Language",
  "help.title": "Controls",
  "help.move": "Move",
  "help.aim": "Aim",
  "help.attack": "Attack",
  "help.block": "Block (50% damage reduction)",
  "help.weapons": "Swap",
  "help.reload": "Reload",
  "help.chat": "In-match chat",
  "help.menu": "Match menu",
  "help.keyMove": "WASD",
  "help.keyAim": "Mouse / right stick",
  "help.keyAttack": "Left click / J",
  "help.keyBlock": "Space / block",
  "help.keyWeapons": "1–6",
  "help.keyReload": "R",
  "help.keyChat": "Enter / T",
  "help.keyMenu": "Esc",
  "help.keyDrive": "W A S D / left stick",
  "help.drive": "Steer in the direction of travel. Push back to reverse.",
  "help.touchHint":
    "Rotate with Q/C, drag with the right mouse button or swipe on open space. Move with the left stick and aim with the right. For Fireball, sniper rifles and grenades, drag to aim and release to fire. Drag to × to cancel. Use E at the yellow ladder to climb or descend.",
  "help.done": "Got it",

  "hud.statusWaiting": "Waiting to start",
  "hud.statusCountdown": "Get ready",
  "hud.statusPlaying": "In play",
  "hud.statusFinished": "Finished",
  "hud.statusReconnecting": "Reconnecting",
  "hud.scoreboard": "Leaderboard",
  "hud.killsShort": "K",
  "hud.deathsShort": "D",
  "hud.killFeed": "Kills",
  "hud.killFeedEntry": "{killer} knocked out {victim}",
  "hud.killConfirm": "Knocked out {name}",
  "hud.kd": "{kills}K · {deaths}D",
  "hud.zombies": "Zombies",
  "hud.survivors": "Survivors",
  "hud.wave": "Wave {wave}/{waves} · {left} left",
  "hud.nextWave": "Next wave in {time}s",
  "hud.base": "Base {health}%",
  "monster.zombie": "Zombie",
  "hud.performance":
    "{fps} FPS · Ping {ping}ms\nJitter {jitter}ms · Tick {tick}",
  "hud.timerSub": "First to {limit} kills",
  "hud.ready": "Ready",
  "hud.respawnTitle": "Down",
  "hud.respawnIn": "{seconds}s to respawn",
  "hud.respawning": "Respawning…",
  "hud.arena": "Arena",
  "hud.roomClosed": "Room closed ({reason}). Returning to lobby…",
  "hud.roomExpired": "Room expired. Returning to lobby…",
  "hud.disconnected": "Disconnected. Reconnecting…",
  "hud.waitingHost": "Waiting for the host to start…",
  "hud.chatPlaceholder": "Say something… Enter to send · Esc to cancel",
  "hud.chatAria": "Match chat",
  "hud.playerJoined": "{name} joined the room",
  "hud.playerLeft": "{name} left the room",
  "hud.playerDisconnected": "{name} disconnected",
  "hud.playerReconnected": "{name} reconnected",
  "hud.killFeedEnv": "{victim} was knocked out",
  "hud.vehicleOutOfFuel": "{name}'s helicopter ran out of fuel and landed",
  "hud.vehicleDestroyed": "{name}'s {vehicle} exploded",
  "hud.treeChopped": "{name} chopped down a tree",
  "hud.fuel": "Fuel {seconds}s",
  "hud.refueling": "Refueling…",

  "overlay.menuTitle": "Match menu",
  "settings.minimap": "Show minimap",
  "overlay.menuSubtitle": "The match continues",
  "overlay.resume": "Resume",
  "overlay.help": "How to play",
  "overlay.settings": "Settings",
  "overlay.leave": "Leave room",
  "overlay.gameOverEyebrow": "Match over",
  "overlay.playerHeader": "Player",
  "overlay.killsHeader": "K",
  "overlay.deathsHeader": "D",
  "overlay.waitingNext": "Waiting for the host",
  "overlay.restart": "Play again",
  "overlay.restartRequested": "Requested…",
  "result.draw": "Draw",
  "result.noWinner": "No winner",
  "result.drawSubtitle": "Draw · {count} players",
  "result.winnerSubtitle": "Winner · {count} players",

  "touch.aria": "Touch controls",
  "touch.move": "Move",
  "touch.aim": "Aim",
  "touch.fire": "Fire",
  "touch.block": "Block",
  "touch.reload": "Reload",
  "touch.chat": "Chat",
  "touch.menu": "Menu",
  "fullscreen.enter": "Full",
  "fullscreen.exit": "Exit",
  "fullscreen.aria": "Toggle fullscreen",

  "weapon.0.name": "Monster",
  "weapon.0.short": "Monster",
  "weapon.1.name": "Shotgun",
  "weapon.1.short": "Shotgun",
  "weapon.2.name": "Pistol",
  "weapon.2.short": "Pistol",
  "weapon.3.name": "Machine gun",
  "weapon.3.short": "MG",
  "weapon.4.name": "Sniper",
  "weapon.4.short": "Sniper",
};

export type TranslationKey = keyof typeof en;

const zh: Record<TranslationKey, string> = {
  "meta.title": "球球乱斗 · Ball Fighting",
  "meta.description":
    "球球乱斗，在烬火海峡体验混战、团队战与丧尸合作生存模式。",
  "meta.appLabel": "球球乱斗",
  "meta.srSummary": "球球乱斗。键盘 WASD 移动，鼠标瞄准，左键攻击，空格格挡。",

  "lang.en": "EN",
  "lang.zh": "中文",

  "common.cancel": "取消",
  "common.confirm": "确定",
  "common.ok": "确定",
  "common.save": "保存",
  "common.done": "完成",
  "common.back": "返回",
  "common.leave": "离开",
  "common.join": "加入",

  "status.waiting": "等待",
  "status.countdown": "倒数",
  "status.playing": "对战中",
  "status.finished": "已结束",
  "status.online": "已连接",
  "status.connecting": "连接中…",
  "status.offline": "断线重连",
  "banner.connecting": "正在连接多人服务器…",
  "banner.disconnected": "网络已断开 · 正在重连 · 点击重试",

  "lobby.titleTop": "球球",
  "lobby.skin": "选择皮肤",
  "skin.classic": "经典",
  "skin.cat": "小猫",
  "skin.bunny": "小兔",
  "skin.bear": "小熊",
  "skin.mage": "火焰法师",
  "mage.elite": "{name} 击倒巨型修格斯，获得护盾并回满法力",
  "mage.help":
    "按 1–3 或点「切换」选择。火球术瞄准后松开发射，魔法飞弹自动追踪三连发，火焰箭发射一枚小火球。三招共享自动回复的法力。",
  "mage.hint": "火焰法师 · 三个招式 · 法力 100 · 每秒回复 10",
  "mage.mana": "{n} 法力",
  "mage.fireball": "瞄准后松手，越过掩体在落点爆炸。",
  "mage.missile": "连续发射三枚自动追踪敌人的魔法飞弹。",
  "mage.bolt": "发射一枚小火球。",
  "weapon.9.name": "火球术",
  "weapon.9.short": "火球术",
  "weapon.10.name": "魔法飞弹",
  "weapon.10.short": "魔法飞弹",
  "weapon.11.name": "火焰箭",
  "weapon.11.short": "火焰箭",
  "rules.ffa": "率先击杀 {kills} 人或时间结束时击杀最多的玩家获胜。",
  "rules.team": "全队累计击杀 {kills} 人即可获胜，队友间无伤害。",
  "rules.zombie":
    "合作守住东桥头，八分钟内消灭 15 波丧尸。每只突破防线的丧尸会扣除基地 10% 耐久。阵亡后 3 秒复活。",
  "mode.ffa": "混战",
  "mode.team": "团队战",
  "mode.zombie": "丧尸生存",
  "map.strait": "烬火海峡",
  "createRoom.mode": "游戏模式",
  "createRoom.map": "地图",
  "help.keyUse": "E",
  "help.use": "上下车",
  "help.keyUpgrade": "F",
  "help.upgrade": "在条纹棚商店旁打开商店。榴弹按住瞄准，松手开火。",
  "help.keyScores": "Tab",
  "help.scores": "战绩",
  "weapon.5.name": "武士刀",
  "weapon.5.short": "武士刀",
  "weapon.6.name": "榴弹炮",
  "weapon.6.short": "榴弹炮",
  "weapon.7.name": "坦克炮",
  "weapon.7.short": "坦克炮",
  "weapon.8.name": "载具撞击",
  "weapon.8.short": "撞击",

  "vehicle.buggy": "越野车",
  "vehicle.tank": "坦克",
  "vehicle.horse": "战马",
  "vehicle.heli": "直升机",

  "monster.starSpawn": "星之精",
  "monster.deepOne": "深潜者",
  "monster.shoggoth": "修格斯",
  "monster.nightgaunt": "夜魇",
  "monster.elderThing": "古老者",

  "shop.title": "商店",
  "shop.gold": "{gold} 金币",
  "shop.buy": "购买",
  "shop.maxed": "已满",
  "shop.active": "生效中",
  "shop.level": "{level}/{max} 级",
  "shop.needExitVehicle": "请先离开当前载具",
  "shop.damage.name": "伤害强化",
  "shop.damage.desc": "武器伤害 +20%",
  "shop.vitality.name": "生命上限",
  "shop.vitality.desc": "生命上限 +25，恢复 25 点生命",
  "shop.skills": "爆发技能",
  "shop.gear": "本局强化",
  "shop.categories":
    "全部载具（34）|01–06  桥面控制|07–12  机动运输|13–18  火力支援|19–24  工程防御|25–30  救援侦察",
  "rig.action": "攻击键",
  "radar.roles": "普|快|警|厨|毒|巨",
  "shop.rides": "载具",
  "shop.barrage.name": "地毯轰炸",
  "shop.barrage.desc": "6 号武器的下一枚榴弹引发五连爆，封锁十字区域。",
  "shop.storm.name": "连锁雷暴",
  "shop.storm.desc": "按格挡锁定附近最多 3 个目标。无目标不消耗。",
  "shop.shield.name": "能量护盾",
  "shop.shield.desc": "补满至 50 点护盾，优先抵挡伤害。",
  "shop.frenzy.name": "超频扳机",
  "shop.frenzy.desc": "接下来 8 次个人攻击冷却缩短 40%。",
  "shop.bonus.name": "额外 20 金币",
  "hud.elite": "{name} 击倒巨型修格斯，获得护盾和轰炸",
  "hud.climb": "爬上楼顶",
  "hud.descend": "下楼",
  "touch.release": "松手开火",
  "touch.cancel": "取消",
  "hud.shield": "盾 {n}",
  "hud.frenzy": "超频 ×{n}",
  "hud.barrage": "榴弹 ×{n}",
  "hud.storm": "格挡雷 ×{n}",
  "hud.houseSearched": "{name} +{gold} 金币 · {reward}",
  "touch.throwHint":
    "拖动瞄准，松手开火，拖到 × 取消。在黄色梯子旁按 E 上下楼。",
  "hud.throwHint": "按住瞄准，松手开火，右键取消。",
  "shop.buggy.name": "越野车",
  "shop.rigPlow.name": "V 铲推土机",
  "shop.rigPlow.desc": "放铲三秒，向两侧分流敌人",
  "shop.rigRoller.name": "双筒压路机",
  "shop.rigRoller.desc": "直行蓄力 200，碾压打断敌人",
  "shop.rigFork.name": "伸缩叉车",
  "shop.rigFork.desc": "叉起面前小怪，再按抛向怪群",
  "shop.rigTow.name": "钢索拖车",
  "shop.rigTow.desc": "钩回 280 内的空车 · 双座",
  "shop.rigBrush.name": "扫街车",
  "shop.rigBrush.desc": "瞄准一侧，横扫两秒",
  "shop.rigHammer.name": "打桩机",
  "shop.rigHammer.desc": "一秒后震退并打断周围敌人",
  "shop.rigHopper.name": "弹簧跳车",
  "shop.rigHopper.desc": "朝准星跳过低矮障碍",
  "shop.rigDrifter.name": "漂移三轮",
  "shop.rigDrifter.desc": "高速甩尾，击退后方敌人",
  "shop.rigJet.name": "逆推喷气橇",
  "shop.rigJet.desc": "喷焰后退，两次连喷后冷却",
  "shop.rigRescue.name": "履带救援车",
  "shop.rigRescue.desc": "接应附近阵亡队友，随车复活 · 双座",
  "shop.rigCable.name": "双锚缆车",
  "shop.rigCable.desc": "设置起点和终点，再按往返 · 双座",
  "shop.rigHover.name": "气垫艇",
  "shop.rigHover.desc": "在河岸外侧横渡海峡 · 双座",
  "shop.rigMortar.name": "迫击炮车",
  "shop.rigMortar.desc": "向瞄准方向 300 处延迟轰炸",
  "shop.rigBroadside.name": "侧舷炮车",
  "shop.rigBroadside.desc": "瞄准一侧，三炮依次开火 · 双座",
  "shop.rigRail.name": "电磁炮车",
  "shop.rigRail.desc": "预热后贯穿一列目标，逐个衰减",
  "shop.rigFlame.name": "喷火车",
  "shop.rigFlame.desc": "持续喷火并点燃地面",
  "shop.rigArc.name": "导电车",
  "shop.rigArc.desc": "连接附近两只怪物，电击沿线敌人",
  "shop.rigSaw.name": "回旋锯车",
  "shop.rigSaw.desc": "抛出锯片，移动车身改变回程",
  "shop.rigShield.name": "盾墙装甲车",
  "shop.rigShield.desc": "展开前盾阻挡 120 伤害 · 双座",
  "shop.rigNet.name": "布网车",
  "shop.rigNet.desc": "在车后布网，缠住经过的敌人",
  "shop.rigWater.name": "消防车",
  "shop.rigWater.desc": "水柱推敌灭火，靠近河岸补水",
  "shop.rigMagnet.name": "排爆车",
  "shop.rigMagnet.desc": "磁吸榴弹，再按抛回，引信继续",
  "shop.rigBarrier.name": "折板路障车",
  "shop.rigBarrier.desc": "在前方立起六秒挡弹板",
  "shop.rigHive.name": "蜂巢拦截车",
  "shop.rigHive.desc": "释放三架无人机拦截怪物弹丸",
  "shop.rigMedic.name": "救护车",
  "shop.rigMedic.desc": "持续三秒治疗最近伤员 · 双座",
  "shop.rigWeld.name": "维修车",
  "shop.rigWeld.desc": "消耗一金币修复附近友车 12 耐久",
  "shop.rigSupply.name": "补给车",
  "shop.rigSupply.desc": "收集附近血包，再向前投送",
  "shop.rigLure.name": "诱饵车",
  "shop.rigLure.desc": "投放诱饵吸引附近普通僵尸",
  "shop.rigRadar.name": "雷达车",
  "shop.rigRadar.desc": "扫描下一批三路来袭僵尸",
  "shop.rigSalvage.name": "回收车",
  "shop.rigSalvage.desc": "吸取金币，回商店按攻击分给队友",

  "shop.buggy.desc": "双人高速载具，转向灵活。",
  "shop.horse.name": "战马",
  "shop.horse.desc": "单人坐骑，转向灵活，耐久较低。",
  "shop.tank.name": "坦克",
  "shop.tank.desc": "重甲，转向慢。驾驶员可发射主炮。",
  "shop.heli.name": "直升机",
  "shop.heli.desc": "双人载具，可飞越掩体。续航 12 秒，落地加油。",

  "lobby.titleBottom": "乱斗",
  "lobby.nameLabel": "昵称",
  "lobby.rename": "改名",
  "lobby.quickMatch": "快速匹配",
  "lobby.createRoom": "创建房间",
  "lobby.findRoom": "房间列表",
  "lobby.aiNote": "空位由 AI 补齐",
  "lobby.help": "操作说明",
  "lobby.settings": "设置",

  "roomList.title": "房间",
  "roomList.refresh": "刷新",
  "roomList.loading": "正在获取房间列表…",
  "roomList.meta": "{count} 间开着 · 每 2 秒刷新",
  "roomList.emptyTitle": "暂无开放房间",
  "roomList.emptyHint": "创建房间，或者快速匹配。",
  "roomList.pleaseWait": "请稍候。",
  "roomList.escBack": "Esc 返回",
  "roomList.join": "加入",
  "roomList.full": "已满",
  "roomList.open": "可以加入",
  "roomList.inProgress": "进行中",
  "roomList.takeOverAi": "中途加入",
  "roomList.password": "密码房",
  "roomList.showing": "仅显示 {visible} / {total} 间",
  "roomList.players": "{current}/{max} 人",
  "roomList.untitled": "未命名房间",
  "roomList.defaultName": "{name}的竞技场",
  "roomList.newRoom": "新房间",

  "waiting.lineup": "玩家",
  "waiting.openSeat": "空位",
  "waiting.aiFills": "AI 补足",
  "waiting.notShown": "另有 {count} 名玩家未显示",
  "waiting.start": "开始游戏",
  "waiting.playAgain": "再来一局",
  "waiting.waitingHost": "等待房主开始",
  "waiting.waitingNext": "等待房主开始下一局",
  "waiting.invite": "邀请好友",
  "waiting.takeoverOn": "允许中途加入",
  "waiting.takeoverOff": "禁止中途加入",

  "badge.host": "房主",
  "badge.ai": "AI {number} · {difficulty}",
  "badge.offline": "掉线",
  "badge.you": "你",

  "ai.easy": "简单",
  "ai.normal": "普通",
  "ai.hard": "困难",

  "chat.title": "聊天",
  "chat.emptyTitle": "暂无消息",
  "chat.emptyHint": "先打个招呼，队友才知道你在。",
  "chat.placeholder": "输入消息",
  "chat.waitingConnection": "等待网络连接…",
  "chat.send": "发送",
  "chat.aria": "聊天消息",
  "countdown.start": "开始",

  "closeReason.server_shutdown": "服务器关闭了房间",
  "closeReason.empty": "房间已空，自动关闭",
  "closeReason.default": "房间已关闭",

  "roomError.room_full": "房间已满",
  "roomError.wrong_password": "房间密码错误",
  "roomError.room_not_found": "房间不存在或已关闭",
  "roomError.already_in_room": "你已经在房间中了",
  "roomError.game_already_started": "游戏已经开始，无法加入",
  "roomError.not_in_room": "你当前不在房间中",
  "roomError.not_host": "仅房主可以进行此操作",
  "roomError.invalid_request": "请求无效，请重试",

  "toast.enteringMatch": "正在进入对战…",
  "toast.lastRoundEnded": "上一局已结束，等待房主开始新一局",
  "toast.joiningInvited": "正在加入邀请的房间…",
  "toast.restoringRoom": "正在尝试恢复上次的房间…",
  "toast.roomCreated": "房间「{name}」已创建",
  "toast.joinedRoom": "已加入「{name}」",
  "toast.restoredRoom": "已恢复「{name}」的连接",
  "toast.playerJoined": "{name} 加入了房间",
  "toast.playerLeft": "{name} 离开了房间",
  "toast.networkReconnected": "网络已重新连接",
  "toast.lookingForRoom": "正在寻找可加入的房间…",
  "toast.joiningRoom": "正在加入「{name}」…",
  "toast.noRoomsCreating": "没有可加入的房间，请选择模式创建新房间",
  "toast.creatingRoom": "正在创建房间…",
  "toast.inviteMissing": "邀请的房间不存在或已关闭",
  "toast.inviteCopied": "邀请链接已复制，发给朋友即可加入",
  "toast.notConnectedRetry": "尚未连接服务器，请稍后再试",
  "toast.notConnected": "尚未连接服务器",
  "toast.hostOnlyStart": "仅房主可以进行此操作",
  "toast.needOnePlayer": "至少需要一名玩家才能开始",
  "toast.startingGame": "正在开始游戏…",
  "toast.leftRoom": "已离开房间",
  "toast.nameRequired": "昵称不能为空",
  "toast.nameUpdated": "昵称已更新",
  "toast.roomsRefreshing": "正在刷新房间列表…",
  "toast.matchLoadFailed": "无法加载对战界面，请重试",
  "toast.shareTitle": "球球乱斗",
  "toast.shareText": "来「{name}」打一局球球乱斗！",

  "dialogs.promptHint": "Enter 确认 · Esc 取消",
  "dialogs.errorRequired": "内容不能为空",
  "dialogs.errorPassword": "请输入密码",
  "rename.title": "修改昵称",
  "rename.label": "昵称",
  "password.title": "密码房",
  "password.label": "加入「{name}」",
  "leave.title": "离开房间",
  "leave.message": "确定离开当前房间？",
  "leave.stay": "取消",

  "createRoom.title": "创建房间",
  "createRoom.name": "房间名称",
  "createRoom.maxPlayers": "人数上限",
  "createRoom.playersOption": "{count} 人",
  "createRoom.aiDifficulty": "AI 难度",
  "createRoom.takeover": "允许中途替换 AI，离场后由 AI 补位",
  "createRoom.password": "房间密码（可选）",
  "createRoom.passwordPlaceholder": "留空表示无密码",
  "createRoom.hint": "开局时由 AI 自动补足空位。",
  "createRoom.create": "创建房间",
  "roomSettings.title": "房间设置",
  "roomSettings.takeover": "允许中途替换 AI，离场后由 AI 补位",
  "roomSettings.teams": "阵营",
  "roomSettings.red": "红队",
  "roomSettings.blue": "蓝队",
  "roomSettings.bothTeams": "红蓝两队都需要至少一名成员。",
  "invite.title": "邀请好友",
  "invite.linkAria": "邀请链接",
  "invite.copy": "复制链接",
  "invite.copied": "已复制",
  "invite.copyManually": "请手动复制",
  "invite.hint": "把链接发给朋友，对方打开后会自动加入这个房间。",
  "settings.title": "设置",
  "settings.sound": "总音量",
  "settings.music": "背景音乐",
  "settings.language": "语言",
  "help.title": "操作说明",
  "help.move": "移动",
  "help.aim": "瞄准",
  "help.attack": "攻击",
  "help.block": "格挡（减伤 50%）",
  "help.weapons": "切换",
  "help.reload": "换弹",
  "help.chat": "对局内聊天",
  "help.menu": "对局菜单",
  "help.keyMove": "WASD",
  "help.keyAim": "鼠标 / 右摇杆",
  "help.keyAttack": "左键 / J",
  "help.keyBlock": "Space / 格挡键",
  "help.keyWeapons": "1–6",
  "help.keyReload": "R",
  "help.keyChat": "Enter / T",
  "help.keyMenu": "Esc",
  "help.keyDrive": "W A S D / 左摇杆",
  "help.drive": "控制行驶方向，向车尾方向推可倒车。",
  "help.touchHint":
    "按 Q/C、按住鼠标右键拖动或横滑屏幕空白处旋转视角。左摇杆移动，右摇杆瞄准。火球术、狙击枪和榴弹拖动瞄准，松手开火，拖到 × 取消。在黄色梯子旁按 E 上下楼。",
  "help.done": "关闭",

  "hud.statusWaiting": "等待开始",
  "hud.statusCountdown": "准备中",
  "hud.statusPlaying": "对战中",
  "hud.statusFinished": "已结束",
  "hud.statusReconnecting": "重连中",
  "hud.scoreboard": "战绩",
  "hud.killsShort": "击杀",
  "hud.deathsShort": "阵亡",
  "hud.killFeed": "击杀",
  "hud.killFeedEntry": "{killer} 击杀 {victim}",
  "hud.killConfirm": "击杀 {name}",
  "hud.kd": "{kills} 杀 · {deaths} 死",
  "hud.zombies": "丧尸",
  "hud.survivors": "幸存者",
  "hud.wave": "第 {wave}/{waves} 波 · 余 {left}",
  "hud.nextWave": "下波 {time} 秒",
  "hud.base": "基地 {health}%",
  "monster.zombie": "丧尸",
  "hud.performance": "{fps} FPS · Ping {ping}ms\n抖动 {jitter}ms · Tick {tick}",
  "hud.timerSub": "目标 {limit} 击杀",
  "hud.ready": "准备开始",
  "hud.respawnTitle": "阵亡",
  "hud.respawnIn": "{seconds} 秒后复活",
  "hud.respawning": "正在复活…",
  "hud.arena": "竞技场",
  "hud.roomClosed": "房间已关闭（{reason}），即将返回大厅…",
  "hud.roomExpired": "房间已失效，即将返回大厅…",
  "hud.disconnected": "连接已断开，正在尝试重连…",
  "hud.waitingHost": "等待房主开始游戏…",
  "hud.chatPlaceholder": "输入消息",
  "hud.chatAria": "对局聊天",
  "hud.playerJoined": "{name} 加入了房间",
  "hud.playerLeft": "{name} 离开了房间",
  "hud.playerDisconnected": "{name} 掉线了",
  "hud.playerReconnected": "{name} 重新连接",
  "hud.killFeedEnv": "{victim} 被击杀",
  "hud.vehicleOutOfFuel": "{name} 的直升机燃料耗尽，已迫降",
  "hud.vehicleDestroyed": "{name} 的{vehicle}爆炸了",
  "hud.treeChopped": "{name} 砍倒了一棵树",
  "hud.fuel": "燃料 {seconds}s",
  "hud.refueling": "加油中…",

  "overlay.menuTitle": "对局菜单",
  "settings.minimap": "显示小地图",
  "overlay.menuSubtitle": "对局进行中",
  "overlay.resume": "继续游戏",
  "overlay.help": "操作说明",
  "overlay.settings": "设置",
  "overlay.leave": "离开房间",
  "overlay.gameOverEyebrow": "本局结束",
  "overlay.playerHeader": "玩家",
  "overlay.killsHeader": "击杀",
  "overlay.deathsHeader": "阵亡",
  "overlay.waitingNext": "等待房主开始下一局",
  "overlay.restart": "再来一局",
  "overlay.restartRequested": "已请求…",
  "result.draw": "平局",
  "result.noWinner": "无人获胜",
  "result.drawSubtitle": "平局 · {count} 人参赛",
  "result.winnerSubtitle": "胜者 · {count} 人参赛",

  "touch.aria": "触屏操作",
  "touch.move": "移动",
  "touch.aim": "瞄准",
  "touch.fire": "开火",
  "touch.block": "格挡",
  "touch.reload": "换弹",
  "touch.chat": "聊天",
  "touch.menu": "菜单",
  "fullscreen.enter": "全屏",
  "fullscreen.exit": "退出",
  "fullscreen.aria": "切换全屏",

  "weapon.0.name": "野怪",
  "weapon.0.short": "野怪",
  "weapon.1.name": "霰弹枪",
  "weapon.1.short": "霰弹枪",
  "weapon.2.name": "手枪",
  "weapon.2.short": "手枪",
  "weapon.3.name": "机枪",
  "weapon.3.short": "机枪",
  "weapon.4.name": "狙击枪",
  "weapon.4.short": "狙击",
};

export type TranslateParams = Record<string, string | number>;

export function preferredLanguage(locale?: string): Language {
  return /^zh(?:-|_|$)/i.test(locale ?? "") ? "zh" : "en";
}

function readStoredLanguage(): Language {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "en" || stored === "zh") return stored;
  } catch {
    // Private browsing may block storage. Browser preferences still apply.
  }
  return preferredLanguage(
    globalThis.navigator?.languages?.[0] || globalThis.navigator?.language,
  );
}

class I18n {
  private current: Language = readStoredLanguage();
  private readonly listeners = new Set<() => void>();

  constructor() {
    this.applyDocumentLanguage();
  }

  public get language(): Language {
    return this.current;
  }

  public t(key: TranslationKey, params?: TranslateParams): string {
    const table: Record<TranslationKey, string> =
      this.current === "zh" ? zh : en;
    let text = table[key] ?? en[key] ?? key;
    if (params) {
      for (const [name, value] of Object.entries(params)) {
        text = text.split(`{${name}}`).join(String(value));
      }
    }
    return text;
  }

  public setLanguage(language: Language): void {
    try {
      localStorage.setItem(STORAGE_KEY, language);
    } catch {
      // Persistence is best-effort; the live switch still applies.
    }
    if (language === this.current) return;
    this.current = language;
    this.applyDocumentLanguage();
    for (const listener of this.listeners) listener();
  }

  public onLanguageChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private applyDocumentLanguage(): void {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    root.lang = this.current === "zh" ? "zh-CN" : "en";
    document.title = this.t("meta.title");
    const description = document.querySelector<HTMLMetaElement>(
      'meta[name="description"]',
    );
    if (description) description.content = this.t("meta.description");
    const app = document.getElementById("app");
    if (app) app.setAttribute("aria-label", this.t("meta.appLabel"));
    const summary = document.getElementById("bf-sr-summary");
    if (summary) summary.textContent = this.t("meta.srSummary");
  }
}

export const i18n = new I18n();

export function t(key: TranslationKey, params?: TranslateParams): string {
  return i18n.t(key, params);
}

export function weaponName(index: number): string {
  return t(`weapon.${clampWeaponIndex(index)}.name` as TranslationKey);
}

export function weaponShortName(index: number): string {
  return t(`weapon.${clampWeaponIndex(index)}.short` as TranslationKey);
}

export function aiDifficultyLabel(value: "easy" | "normal" | "hard"): string {
  return t(`ai.${value}` as TranslationKey);
}

const AI_NAME_PATTERN = /^AI (\d+)·(简单|普通|困难|Easy|Normal|Hard)$/;
const MONSTER_NAME_KEYS: Record<string, TranslationKey> = {
  丧尸: "monster.zombie",
  星之精: "monster.starSpawn",
  深潜者: "monster.deepOne",
  修格斯: "monster.shoggoth",
  夜魇: "monster.nightgaunt",
  古老者: "monster.elderThing",
};

/** Server-generated AI names carry the difficulty tier; rebuild them locally. */
export function localizedPlayerName(name: string): string {
  const monsterKey = MONSTER_NAME_KEYS[name];
  if (monsterKey) return t(monsterKey);
  const match = AI_NAME_PATTERN.exec(name);
  if (!match) return name;
  const tier = match[2];
  const difficulty =
    tier === "简单" || tier === "Easy"
      ? "easy"
      : tier === "困难" || tier === "Hard"
        ? "hard"
        : "normal";
  return t("badge.ai", {
    number: match[1],
    difficulty: aiDifficultyLabel(difficulty),
  });
}

export function closedReasonLabel(reason: string): string {
  const key =
    reason === "server_shutdown" || reason === "empty"
      ? (`closeReason.${reason}` as TranslationKey)
      : "closeReason.default";
  return t(key);
}

function clampWeaponIndex(index: number): number {
  const rounded = Number.isFinite(index) ? Math.round(index) : 0;
  return Math.min(11, Math.max(0, rounded));
}

/** Update static DOM labels that opted into the dictionary. */
export function applyDomTranslations(root: ParentNode = document): void {
  if (typeof document === "undefined") return;

  root.querySelectorAll<HTMLElement>("[data-i18n]").forEach((element) => {
    const key = element.dataset.i18n;
    if (key) element.textContent = t(key as TranslationKey);
  });

  root
    .querySelectorAll<HTMLElement>("[data-i18n-placeholder]")
    .forEach((element) => {
      const key = element.dataset.i18nPlaceholder;
      if (key && element instanceof HTMLInputElement) {
        element.placeholder = t(key as TranslationKey);
      }
    });

  root.querySelectorAll<HTMLElement>("[data-i18n-aria]").forEach((element) => {
    const key = element.dataset.i18nAria;
    if (key) element.setAttribute("aria-label", t(key as TranslationKey));
  });

  root.querySelectorAll<HTMLElement>("[data-lang]").forEach((element) => {
    element.setAttribute(
      "aria-pressed",
      String(element.dataset.lang === i18n.language),
    );
  });
}
