export type CoverStyle = {
  name: string
  sample: string
  palette: string[]
  motif: string
  prompt: string
}

function colors(hexes: string) {
  return hexes.split(' ').map(hex => '#' + hex)
}

function style(name: string, sample: string, palette: string, motif: string, colorPrompt = ''): CoverStyle {
  return { name, sample, palette: colors(palette), motif, prompt: motif + colorPrompt }
}

export const coverRichness = {
  简约: {
    hint: '少量用色，大幅留白', mood: '柔和',
    prompt: '只保留主体和至多一处点缀。留出一半以上的平静空间，简化轮廓，省去密集纹理。选 2 到 3 种主色。',
  },
  均衡: {
    hint: '疏密有致，主次分明', mood: '自然',
    prompt: '以主体为视觉中心，搭配两三个与内容相关的细节。留出约三分之一空间，选 3 到 4 种主色，清晰区分前后景。',
  },
  丰富: {
    hint: '多彩层次，细节丰富', mood: '鲜明',
    prompt: '从文章中提炼三到五个相互呼应的细节，铺开前景、中景和远景。充分使用色板的 5 种颜色，加入冷暖变化、材质纹理和局部反光，主体周围保留少量留白。',
  },
  绚丽: {
    hint: '画面饱满，装饰繁复', mood: '浓烈',
    prompt: '围绕主体安排多组与主题相关的繁复细节，向画面两端延展，构图饱满。用色板全色和衍生色穿插重复纹样、精细装饰和跳跃的高光，让主体最醒目。',
  },
} as const

export const coverMoods = {
  柔和: { prompt: '降低饱和度和明暗反差，让色块轻柔过渡。' },
  自然: { prompt: '自然饱和，明暗对比适中，强调色集中在视觉焦点。' },
  鲜明: { prompt: '提高色彩纯度，以清晰的明暗差异强化层次。' },
  浓烈: { prompt: '用高饱和撞色和强烈明暗对比制造视觉冲击，避免大面积过曝。' },
}

export const coverCompositions = {
  主体特写: '用近景放大最有代表性的物件，集中描绘其轮廓与关键特征。',
  场景叙事: '选取一个具体瞬间，以环境和动作交代人物或物件之间的关系。',
  概念构图: '将核心概念转成有关联的形状、路径和空间关系。',
  视觉隐喻: '将主题与一个熟悉的物件巧妙结合，用单个视觉比喻表达寓意。',
  留白构图: '将焦点置于画面一侧，细节集中在焦点附近，另一侧留出安静空间。',
}

export const coverPalettes = {
  暖阳: 'FFF3D9 F3B34C E6683B C74431 63322F',
  雅致: 'F7F4EB BDC9C6 758A95 B69660 30394B',
  冷调: 'EAF6FF 85D2D5 3998C6 34559C 182B52',
  暗夜: '101529 233455 5478AC A898E5 E1EDFF',
  大地: 'F2E8D4 B8AE76 71805A B6603F 503F36',
  撞色: 'FFF5CB FF4F64 1758CF 11B49F FFBA00',
  粉彩: 'FFF6F3 F6B9BD CBBDEB A8D8DC 75618E',
  单色: 'F1F3F5 C8CDD2 8C959E 525D67 202931',
  复古: 'F5E4BB CB9B37 BD5238 477C7C 443844',
  双色: 'FFF2D5 FFB065 F07338 394CAA 182451',
  马卡龙: 'FFFAEB FFAABD 97E2C9 94C9FF B38AE4',
}

export const coverTechniques = {
  扁平矢量: { prompt: '用干净的轮廓和整块平涂区分层次。' },
  手绘线稿: { prompt: '用略有起伏的手绘笔触与短排线表现质感。' },
  绘画笔触: { prompt: '以透明叠色和有方向的弧形笔触塑造体积。' },
  数字插画: { prompt: '以精细的轮廓光和柔和的渐变明暗塑形。' },
  像素画: { prompt: '用阶梯轮廓和像素色块，避免细碎曲线。' },
  粉笔画: { prompt: '用断续的粉笔线、粗糙排线和擦痕刻画造型。' },
  丝网印刷: { prompt: '以套色版画的粗轮廓、硬边阴影与油墨颗粒表现主题。' },
}

export type CoverOptions = {
  richness: keyof typeof coverRichness
  composition: keyof typeof coverCompositions | ''
  palette: keyof typeof coverPalettes | ''
  technique: keyof typeof coverTechniques | ''
  mood: keyof typeof coverMoods | ''
}

export const defaultCoverOptions: CoverOptions = {
  richness: '均衡', composition: '', palette: '', technique: '', mood: '',
}

export function coverAppearance(style: CoverStyle, options: CoverOptions) {
  const richness = coverRichness[options.richness]
  const mood = options.mood || richness.mood
  const technique = options.technique ? coverTechniques[options.technique] : undefined
  const palette = options.palette ? colors(coverPalettes[options.palette]) : style.palette
  const prompt = options.palette ? style.motif : style.prompt
  return { richness, mood, technique, palette, prompt }
}

export const coverGroups = [
  {
    name: '手绘与生活',
    styles: [
      style('绘本水彩', 'watercolor', 'F9F3DF B7D6D3 6594A0 285363 E9A270',
        '像一页横向水彩绘本。以透明色层叠染远近空间，轮廓柔软，保留纸白和边缘深浅变化。', '在视觉中心点入一处暖光。'),
      style('莫兰迪手账', 'morandi', 'F5F0E6 B9C3AD 7BA3A8 D4956A 4A4540',
        '以手账细笔勾勒文中的日常物件，搭配植物、便签或小涂鸦，纸面有自然的拼贴层次。', '暖白纸上用灰绿、陶土橙和炭棕作画。'),
      style('手工剪纸', 'papercut', 'FFF8F0 F6C16C E87E69 599695 304963',
        '用轮廓略有起伏的彩纸剪出主体，前景、中景和远景逐层叠放。色块有明确的遮挡和纸边，像一座带柔和投影的纸雕小剧场。'),
      style('日系可爱', 'kawaii', 'FFF1E6 FFB6C1 98D8C8 B8A7E0 634862',
        '把文中最有代表性的物件画成圆润的小角色，加入豆豆眼、腮红、弧形高光和星芒。', '搭配柔和的粉、薄荷绿和淡紫。'),
      style('手绘课堂', 'sketchbook', 'F5F0E8 A8D8EA B5E5CF D5C6E0 37343B',
        '用马克笔课堂速写，以自然微颤的线条勾勒主角，用简笔小人和手绘箭头讲清动作或关系。', '炭色线条搭配马卡龙色块。'),
      style('古典博物志', 'naturalhistory', 'F4E4BC C9B086 9B6848 704214 A84838',
        '仿自然科学图鉴和古典铜版画。精绘代表性标本、器械或建筑，用细密排线表现阴影。', '羊皮纸底色配褐色墨线和暗红点缀。'),
    ],
  },
  {
    name: '科技与线稿',
    styles: [
      style('赛博霓虹', 'cyberpunk', '080E26 251746 00D9FF E756DE 9185FF',
        '勾勒与笔记相关的未来夜景。利用透视、局部反光和流动光轨引导视线，保留暗部。', '深靛蓝夜色中用电光青和紫红色描边。'),
      style('工程蓝图', 'blueprint', '102844 1E4670 65D5E5 E1F5FF F6AF43',
        '绘制主角的轴测图或结构分解图。各部件沿同一轴线排列，配尺寸辅助线与局部剖面。', '深蓝制图纸上用冰蓝细线绘制，以琥珀色强调核心部件。'),
      style('未来实验室', 'laboratory', 'F2F2F2 B8D8BE 2D2926 E91E63 FFE340',
        '仿实验记录纸上的科研示意图，组合精密圆弧、标尺刻度和半透明剖面。', '灰白底、炭灰细线配鼠尾草绿，荧光粉和柠檬黄突出关键区域。'),
      style('界面线框', 'wireframe', 'F8FAFD DCE3ED 91A0B5 364157 397DE8',
        '画出有前后层次的界面原型，将主题转译成交互场景。通过指针、控件和选中区域提示核心动作。', '以灰蓝为底，重点操作用明蓝强调。'),
      style('轨道交通图', 'transit', 'FAF8EF 3278BF E35647 3DA786 E6AE35',
        '把文章脉络画成地铁线路图。线路沿水平和斜向穿行，用圆润弯道、空心站点和换乘环强调关系，在终点绘制主题图标。', '以蓝、红、绿、黄区分线路。'),
      style('极简说明书', 'assembly', 'FFFCF4 E2E5E5 293135 4285C5 D35C45',
        '以装配说明书的风格绘制清晰的物体轮廓，用一致线宽描绘动作和组装关系，局部填色突出关键部件。', '黑白为主，局部用蓝色强调。'),
    ],
  },
  {
    name: '平面与复古',
    styles: [
      style('孟菲斯插画', 'memphis', 'F5F1FF 684CD9 FF865C 21AC9E FFCE56',
        '现代杂志扁平插画，运用夸张比例的人物或物件、大面积曲线形色块和灵动的小几何点缀。', '紫色、橙色和青绿色形成鲜明节奏。'),
      style('波普漫画', 'popart', 'FFF5DB 242035 F14842 3872CA FFE24B',
        '用美式漫画分镜和强烈对角线表现运动，粗描边、夸张剪影与明暗硬切，视觉焦点集中。', '黑色轮廓搭配红黄蓝三原色。'),
      style('复古海报', 'retroposter', 'F5EBDD E98672 79B6D1 DDA73B 232323',
        '采用七十年代印刷海报和瑞士网格构图。用厚重轮廓，让主体跨越相邻色块，强调秩序与节奏感。', '暖奶油底色搭配鲑鱼红、芥末黄和黑色。'),
      style('复古弹窗', 'retrodesktop', '12B8DE F5F0E6 FF8D7C F5C44C 1D1D25',
        '仿九十年代桌面弹窗拼贴。层叠带有厚边、硬投影和像素图标的窗口，在主窗口绘制笔记场景。', '用黑色外框、湖蓝底与明黄标题栏。'),
      style('像素世界', 'pixel', '161938 384A90 60C4D2 FFA16C FFE9AB',
        '用复古像素游戏的横向卷轴视角描绘主题。限制色阶，以块状剪影、阶梯边缘、明暗分区和少量发亮像素制造景深，避免细密线条。'),
      style('黑板粉笔', 'chalkboard', '182D29 F2F1DB FFDD75 8BD7D2 F4ABAD',
        '用黑板粉笔速写核心物件，粗细线交替，重复轮廓与排线模拟粉笔痕迹。', '墨绿色黑板上用暖白粉笔，明黄和浅蓝突出关键细节。'),
    ],
  },
  {
    name: '立体与材质',
    styles: [
      style('折纸艺术', 'origami', 'F5F1EB 346B93 64A9AC E26955 EAC266',
        '将主题折成精致的立体纸艺造型，以共享边界的三角形和多边形拼出折面。光从左上方照来，相邻折面使用同色系深浅变化，轮廓简洁。'),
      style('黏土定格', 'clay', 'F6E5CF F19169 56A69D EDB84F 425477',
        '设计一个定格动画里的微缩黏土场景。主体由饱满圆润的软质部件组成，沿左上方添加弧形高光和边缘暗面，接触处有柔和阴影。'),
      style('积木模型', 'bricks', 'EDF0F2 E94739 2564BC FFCB34 42A66B',
        '用拼插积木搭建文章中的场景，统一等距透视，顶面明亮、侧面偏暗。通过小圆凸点和模块接缝表现积木质感。', '搭配红黄蓝小部件。'),
      style('俯拍静物', 'flatlay', 'EAE4D8 859C86 B16A46 344D57 D8B664',
        '从正上方俯视，将与主题相关的物品按直角和统一间距有序平铺。突出各自的材质和形状，背景干净，阴影方向统一。'),
    ],
  },
]
