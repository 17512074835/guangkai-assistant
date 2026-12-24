/** v1.2.2 原创卡通宠物素材（纯内联 SVG，无外部图片/字体依赖，项目原创授权）
 *  supports: cat 猫 / dog 狗 / rabbit 兔子 / fox 狐狸 / bear 小熊 / dragon 小龙 + 旧版 mochi / jiaolong / fenghuang
 *  actions: idle 待机 / happy 开心 / sleep 睡觉 / eat 进食 / levelup 升级
 */

export type PetAction = 'idle' | 'happy' | 'sleep' | 'eat' | 'levelup'

export const PET_ACTION_LABELS: Record<PetAction, string> = {
  idle: '待机', happy: '开心', sleep: '睡觉', eat: '进食', levelup: '升级',
}

interface Palette { body: string; dark: string; belly: string; ear: string; cheek: string; accent: string }

const PALETTES: Record<string, Palette> = {
  cat: { body: '#f6c479', dark: '#c97b38', belly: '#fff6e5', ear: '#f0a65c', cheek: '#ffb3b8', accent: '#e8873a' },
  dog: { body: '#c98f5a', dark: '#8b5a2b', belly: '#fde9cd', ear: '#8b5a2b', cheek: '#ffc2b0', accent: '#e07a5f' },
  rabbit: { body: '#f4f1f8', dark: '#bfb7d6', belly: '#ffffff', ear: '#ffd2dc', cheek: '#ffb3c6', accent: '#e8a0b8' },
  fox: { body: '#f08a3c', dark: '#b8541a', belly: '#fff3e0', ear: '#d1651e', cheek: '#ffc2a8', accent: '#ffe0b2' },
  bear: { body: '#b0794b', dark: '#7a4e2a', belly: '#f6e1c1', ear: '#d49a67', cheek: '#ffc2b0', accent: '#d9a066' },
  dragon: { body: '#5ec2a8', dark: '#2b7a68', belly: '#e8fff7', ear: '#8fe3c9', cheek: '#ffc2b0', accent: '#ffd166' },
  mochi: { body: '#f7f1e8', dark: '#cbbca8', belly: '#ffffff', ear: '#f1d7c0', cheek: '#ffb3b8', accent: '#f2a65a' },
  jiaolong: { body: '#5ec2a8', dark: '#2b7a68', belly: '#e8fff7', ear: '#8fe3c9', cheek: '#ffc2b0', accent: '#ffd166' },
  fenghuang: { body: '#f6a35c', dark: '#c0521c', belly: '#fff1dd', ear: '#ffd166', cheek: '#ffb3b8', accent: '#e63946' },
}

/** 把历史皮肤 id 映射为配色变体 */
function paletteOf(species: string, skin?: string): Palette {
  const base = PALETTES[species] ?? PALETTES.cat
  if (!skin) return base
  if (skin === 'mochi-star') return { ...base, accent: '#ffd166' }
  if (skin === 'mochi-scholar') return { ...base, accent: '#4c6ef5' }
  if (skin === 'jiaolong-azure') return { body: '#4d8fd6', dark: '#1f4f8a', belly: '#e6f0ff', ear: '#7fb6ef', cheek: '#ffc2b0', accent: '#ffd166' }
  if (skin === 'fenghuang-gold') return { body: '#ffcc4d', dark: '#c98a00', belly: '#fff6dc', ear: '#ffe58a', cheek: '#ffb3b8', accent: '#ff6b35' }
  return base
}


export interface PetArtProps {
  species: string
  /** 0 幼崽 / 1 少年 / 2 青年 / 3 成年 */
  stage?: number
  skin?: string
  action?: PetAction
  size?: number
  /** 不播放动画（设置里关掉动画或系统减少动态） */
  still?: boolean
  className?: string
  title?: string
}

/** 原创卡通宠物 SVG（无 emoji，无外链） */
export function PetArt({ species, stage = 0, skin, action = 'idle', size = 96, still, className, title }: PetArtProps) {
  const sp = species in PALETTES ? species : 'cat'
  const p = paletteOf(sp, skin)
  const isDragon = sp === 'dragon' || sp === 'jiaolong' || sp === 'fenghuang'
  const isRabbit = sp === 'rabbit'
  const isDog = sp === 'dog'
  const isFox = sp === 'fox'
  const isBear = sp === 'bear' || sp === 'mochi'

  const sleep = action === 'sleep'
  const happy = action === 'happy' || action === 'levelup'
  const eat = action === 'eat'
  const growth = 1 + Math.min(3, Math.max(0, stage)) * 0.035
  const cls = ['gk-pet-art', `is-${action}`, still ? 'still' : '', className ?? ''].join(' ').trim()
  const label = title ?? '宠物'

  // 眼睛
  const eye = (cx: number) => sleep
    ? <path key={cx} d={`M${cx - 7} 92 q7 6 14 0`} stroke="#3b2b22" strokeWidth="3.2" fill="none" strokeLinecap="round" />
    : <g key={cx}>
        <ellipse cx={cx} cy={91} rx={7.6} ry={8.6} fill="#3b2b22" />
        <circle cx={cx + 2.6} cy={87.4} r={2.7} fill="#fff" />
        {happy && <circle cx={cx - 2.6} cy={95} r={1.6} fill="#fff" />}
      </g>

  return (
    <svg viewBox="0 0 200 200" width={size} height={size} className={cls} role="img" aria-label={label} style={{ overflow: 'visible' }}>
      <defs>
        <radialGradient id="gkpet-glow" cx="50%" cy="42%" r="60%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
          <stop offset="100%" stopColor={p.body} stopOpacity="0" />
        </radialGradient>
      </defs>
      <g className="gk-pet-glow">
        <ellipse cx="100" cy="182" rx="70" ry="12" fill="#000" opacity="0.10" />
        <circle cx="100" cy="128" r="72" fill="url(#gkpet-glow)" opacity="0.55" />
      </g>
      <g className="gk-pet-body" transform={`translate(100 132) scale(${growth}) translate(-100 -132)`}>
        {/* 尾巴 */}
        {isDragon ? (
          <path className="gk-pet-tail" d="M148 150 q34 -6 30 -34 q-4 -18 -20 -16 q12 12 2 26 q-10 14 -24 8z" fill={p.body} stroke={p.dark} strokeWidth="3" strokeLinejoin="round" />
        ) : isRabbit ? (
          <circle className="gk-pet-tail" cx="158" cy="160" r="12" fill={p.belly} stroke={p.dark} strokeWidth="2.5" />
        ) : (
          <path className="gk-pet-tail" d="M142 160 q40 -4 36 -40 q-3 -20 -22 -18 q16 12 4 28 q-10 12 -18 8z" fill={isFox ? p.accent : p.body} stroke={p.dark} strokeWidth="3" strokeLinejoin="round" />
        )}

        {/* 身体 */}
        <ellipse cx="100" cy="156" rx="46" ry="40" fill={p.body} stroke={p.dark} strokeWidth="3.5" />
        <ellipse cx="100" cy="162" rx="27" ry="28" fill={p.belly} />
        {/* 小脚 */}
        <ellipse cx="78" cy="190" rx="15" ry="9" fill={p.body} stroke={p.dark} strokeWidth="3" />
        <ellipse cx="122" cy="190" rx="15" ry="9" fill={p.body} stroke={p.dark} strokeWidth="3" />
        {/* 手 */}
        <ellipse className="gk-pet-paw-l" cx="56" cy="158" rx="12" ry="9" fill={p.body} stroke={p.dark} strokeWidth="3" transform="rotate(-20 56 158)" />
        <ellipse className="gk-pet-paw-r" cx="144" cy="158" rx="12" ry="9" fill={p.body} stroke={p.dark} strokeWidth="3" transform="rotate(20 144 158)" />

        {/* 耳朵 */}
        {isDragon ? (
          <g>
            <path d="M58 78 q-12 -30 6 -36 q6 16 16 26z" fill={p.ear} stroke={p.dark} strokeWidth="3" strokeLinejoin="round" />
            <path d="M142 78 q12 -30 -6 -36 q-6 16 -16 26z" fill={p.ear} stroke={p.dark} strokeWidth="3" strokeLinejoin="round" />
          </g>
        ) : isRabbit ? (
          <g>
            <ellipse cx="74" cy="42" rx="13" ry="36" fill={p.body} stroke={p.dark} strokeWidth="3" transform="rotate(-8 74 42)" />
            <ellipse cx="126" cy="42" rx="13" ry="36" fill={p.body} stroke={p.dark} strokeWidth="3" transform="rotate(8 126 42)" />
            <ellipse cx="74" cy="44" rx="5" ry="24" fill={p.ear} transform="rotate(-8 74 44)" />
            <ellipse cx="126" cy="44" rx="5" ry="24" fill={p.ear} transform="rotate(8 126 44)" />
          </g>
        ) : isDog ? (
          <g>
            <ellipse cx="52" cy="92" rx="16" ry="30" fill={p.ear} stroke={p.dark} strokeWidth="3" transform="rotate(14 52 92)" />
            <ellipse cx="148" cy="92" rx="16" ry="30" fill={p.ear} stroke={p.dark} strokeWidth="3" transform="rotate(-14 148 92)" />
          </g>
        ) : isBear ? (
          <g>
            <circle cx="56" cy="62" r="19" fill={p.body} stroke={p.dark} strokeWidth="3" />
            <circle cx="144" cy="62" r="19" fill={p.body} stroke={p.dark} strokeWidth="3" />
            <circle cx="56" cy="62" r="9" fill={p.ear} />
            <circle cx="144" cy="62" r="9" fill={p.ear} />
          </g>
        ) : (
          <g>
            <path d={isFox ? 'M52 70 L50 26 L86 54 Z' : 'M54 70 q-2 -34 8 -38 q18 8 28 30z'} fill={p.body} stroke={p.dark} strokeWidth="3" strokeLinejoin="round" />
            <path d={isFox ? 'M148 70 L150 26 L114 54 Z' : 'M146 70 q2 -34 -8 -38 q-18 8 -28 30z'} fill={p.body} stroke={p.dark} strokeWidth="3" strokeLinejoin="round" />
            <path d="M60 60 L58 36 L78 52 Z" fill={p.ear} />
            <path d="M140 60 L142 36 L122 52 Z" fill={p.ear} />
          </g>
        )}

        {/* 头 */}
        <ellipse cx="100" cy="96" rx="56" ry="50" fill={p.body} stroke={p.dark} strokeWidth="3.5" />
        {/* 脸部白色区（狗/狐狸/熊） */}
        {(isDog || isFox || isBear) && <ellipse cx="100" cy="118" rx="30" ry="22" fill={p.belly} opacity="0.92" />}
        {/* 龙角 / 龙须 */}
        {isDragon && (
          <g stroke={p.accent} strokeWidth="4" strokeLinecap="round" fill="none">
            <path d="M84 50 q-6 -14 2 -18" /><path d="M116 50 q6 -14 -2 -18" />
            <path d="M46 108 q-16 2 -20 -6" /><path d="M154 108 q16 2 20 -6" />
          </g>
        )}
        {sp === 'fenghuang' && (
          <g fill={p.accent}>
            <path d="M96 40 q6 -18 18 -20 q-4 12 0 22z" /><path d="M100 48 q-2 -16 -14 -20 q4 12 8 22z" />
          </g>
        )}
        {/* 名牌配饰（皮肤） */}
        {skin === 'mochi-star' && <path d="M100 30 l4 9 h10 l-8 6 3 10 -9 -6 -9 6 3 -10 -8 -6 h10z" fill="#ffd166" stroke="#e8a800" strokeWidth="1.5" />}
        {skin === 'mochi-scholar' && (
          <g fill="none" stroke="#3b5bdb" strokeWidth="3">
            <circle cx="82" cy="92" r="13" /><circle cx="118" cy="92" r="13" /><path d="M95 92 h10" />
          </g>
        )}

        {/* 眼睛 */}
        <g className="gk-pet-eyes">{eye(82)}{eye(118)}</g>

        {/* 腮红 */}
        <ellipse cx="64" cy="112" rx="10" ry="6" fill={p.cheek} opacity="0.75" />
        <ellipse cx="136" cy="112" rx="10" ry="6" fill={p.cheek} opacity="0.75" />

        {/* 鼻子/嘴 */}
        {eat ? (
          <g>
            <ellipse cx="100" cy="116" rx="9" ry="8" fill="#7a3b2e" />
            <ellipse cx="100" cy="119" rx="5" ry="4" fill="#ff8a8a" />
            <path d="M84 134 q16 10 32 0" stroke={p.dark} strokeWidth="3" fill="none" strokeLinecap="round" />
          </g>
        ) : happy ? (
          <g>
            <ellipse cx="100" cy="112" rx="6" ry="5" fill={p.dark} />
            <path d="M86 122 q14 16 28 0" stroke={p.dark} strokeWidth="3" fill="none" strokeLinecap="round" transform="rotate(180 100 126)" />
          </g>
        ) : sleep ? (
          <g>
            <ellipse cx="100" cy="112" rx="5" ry="4" fill={p.dark} />
            <path d="M94 124 q6 5 12 0" stroke={p.dark} strokeWidth="2.8" fill="none" strokeLinecap="round" />
          </g>
        ) : (
          <g>
            <ellipse cx="100" cy="110" rx="6" ry="5" fill={p.dark} />
            <path d="M90 120 q10 9 20 0" stroke={p.dark} strokeWidth="3" fill="none" strokeLinecap="round" />
          </g>
        )}
      </g>

      {/* 动作特效 */}
      {happy && (
        <g className="gk-pet-fx" fill={p.accent}>
          <path d="M24 60 l4 9 9 2 -7 6 2 9 -8 -5 -8 5 2 -9 -7 -6 9 -2z" />
          <path d="M176 50 l3 7 7 1 -5 5 2 7 -7 -4 -6 4 1 -7 -6 -4 7 -1z" opacity="0.85" />
          {action === 'levelup' && <text x="100" y="26" textAnchor="middle" fontSize="20" fontWeight="800" fill={p.dark}>★</text>}
        </g>
      )}
      {sleep && (
        <g className="gk-pet-fx" fill="#8a8fb5" fontSize="20" fontWeight="800">
          <text x="152" y="54">z</text><text x="166" y="36">Z</text>
        </g>
      )}
      {eat && (
        <g className="gk-pet-fx">
          <ellipse cx="100" cy="176" rx="22" ry="7" fill="#e9c48b" stroke="#c79a5a" strokeWidth="2.5" />
          <path d="M86 172 q14 -10 28 0z" fill="#fff7e6" stroke="#c79a5a" strokeWidth="2" />
        </g>
      )}
    </svg>
  )
}


export interface PetFigureProps {
  artSpecies?: string
  species?: string
  stage?: number
  skin?: string
  customArt?: string
  action?: PetAction
  size?: number
  still?: boolean
  className?: string
}

/** 任意位置展示宠物（自定义图片优先 → 卡通形象）；旧数据用 species 推导 artSpecies */
export function PetFigure({ artSpecies, species, stage = 0, skin, customArt, action = 'idle', size = 72, still, className }: PetFigureProps) {
  if (customArt) {
    return <img src={customArt} alt="宠物" className={`gk-pet-img ${still ? 'still' : ''} ${className ?? ''}`} style={{ width: size, height: size, objectFit: 'contain', verticalAlign: 'middle' }} />
  }
  const sp = artSpecies ?? (species === 'jiaolong' ? 'dragon' : species === 'fenghuang' ? 'fenghuang' : 'cat')
  return <PetArt species={sp} stage={stage} skin={skin} action={action} size={size} still={still} className={className} title="宠物" />
}
