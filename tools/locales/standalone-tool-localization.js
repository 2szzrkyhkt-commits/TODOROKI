(() => {
  const languages = [
    ['ja', '日本語'], ['en', 'English'], ['es', 'Español'],
    ['pt-BR', 'Português'], ['zh-CN', '简体中文'], ['zh-TW', '繁體中文']
  ];
  const localeAliases = { pt: 'pt-BR', 'zh-Hans': 'zh-CN', 'zh-Hant': 'zh-TW' };
  const raw = new URL(location.href).searchParams.get('lang') || localStorage.getItem('todoroki-tool-language') || 'ja';
  const selected = localeAliases[raw] || raw;
  const locale = languages.some(([id]) => id === selected) ? selected : 'ja';
  const column = languages.findIndex(([id]) => id === locale);
  const rows = {
    '日本株': ['Japan stocks','Acciones japonesas','Ações japonesas','日本股票','日本股票'],
    '米国株': ['U.S. stocks','Acciones de EE. UU.','Ações dos EUA','美国股票','美國股票'],
    '企業分析': ['Company analysis','Análisis de empresas','Análise de empresas','企业分析','企業分析'],
    '企業分析ツール β版': ['Company Research Lab · Beta','Análisis de empresas · Beta','Análise de empresas · Beta','企业分析工具 · Beta','企業分析工具 · Beta'],
    '米国企業分析ツール β版': ['U.S. Equity Research · Beta','Análisis de empresas de EE. UU. · Beta','Análise de empresas dos EUA · Beta','美国企业分析工具 · Beta','美國企業分析工具 · Beta'],
    '日本経済を見える化': ['Japan Economic Data','Datos económicos de Japón','Dados económicos do Japão','日本经济数据','日本經濟數據'],
    '米国経済を見える化': ['U.S. Economic Data','Datos económicos de EE. UU.','Dados económicos dos EUA','美国经济数据','美國經濟數據'],
    '銘柄を探す': ['Find a company','Buscar una empresa','Buscar uma empresa','查找公司','搜尋公司'],
    '銘柄を検索・選択してください': ['Search for and select a company','Busque y seleccione una empresa','Pesquise e selecione uma empresa','搜索并选择一家公司','搜尋並選擇一家公司'],
    '企業名か銘柄コードを入力してください。例：7203、トヨタ': ['Enter a company name or ticker. Example: 7203 or Toyota','Introduzca el nombre de una empresa o su símbolo. Ejemplo: 7203 o Toyota','Digite o nome ou ticker de uma empresa. Exemplo: 7203 ou Toyota','输入公司名称或股票代码。例如：7203 或 Toyota','輸入公司名稱或股票代碼。例如：7203 或 Toyota'],
    '企業名または銘柄コード': ['Company name or ticker','Nombre de empresa o símbolo','Nome da empresa ou ticker','公司名称或股票代码','公司名稱或股票代碼'],
    '企業名・証券コード': ['Company name or ticker','Nombre de empresa o símbolo','Nome da empresa ou ticker','公司名称或股票代码','公司名稱或股票代碼'],
    '最近の検索': ['Recent searches','Búsquedas recientes','Buscas recentes','最近搜索','最近搜尋'],
    '最近閲覧した銘柄': ['Recently viewed companies','Empresas consultadas','Empresas visualizadas recentemente','最近查看的公司','最近瀏覽的公司'],
    '新しい銘柄を検索': ['Search for another company','Buscar otra empresa','Buscar outra empresa','搜索其他公司','搜尋其他公司'],
    '閲覧履歴・検索履歴・お気に入りは、このブラウザ内に保存します。': ['Viewed companies, search history, and favorites are stored in this browser.','Las empresas consultadas, el historial de búsqueda y los favoritos se guardan en este navegador.','As empresas visualizadas, o histórico de buscas e os favoritos ficam salvos neste navegador.','浏览记录、搜索记录和收藏内容保存在此浏览器中。','瀏覽紀錄、搜尋紀錄和收藏項目會儲存在此瀏覽器中。'],
    '履歴を削除': ['Clear history','Borrar historial','Limpar histórico','清除历史记录','清除歷史記錄'],
    '基本情報': ['Overview','Información general','Visão geral','基本信息','基本資訊'],
    '概要': ['Summary','Resumen','Resumo','摘要','摘要'],
    '決算情報': ['Financial statements','Estados financieros','Demonstrações financeiras','财务报表','財務報表'],
    '提出書類': ['Filings','Presentaciones','Documentos arquivados','申报文件','申報文件'],
    '財務健全性': ['Financial strength','Solidez financiera','Saúde financeira','财务稳健性','財務健全度'],
    '財務・指標': ['Financials & ratios','Finanzas e indicadores','Finanças e indicadores','财务与指标','財務與指標'],
    '収録済み開示値': ['Reported figures available','Datos publicados disponibles','Valores divulgados disponíveis','已收录披露数据','已收錄揭露數據'],
    '収益力': ['Profitability','Rentabilidad','Rentabilidade','盈利能力','獲利能力'],
    '業績グラフ': ['Performance charts','Gráficos de resultados','Gráficos de desempenho','业绩图表','業績圖表'],
    '企業価値': ['Business value','Valor empresarial','Valor da empresa','企业价值','企業價值'],
    '企業価値・計算条件を見る': ['Business value & assumptions','Valor empresarial y supuestos','Valor da empresa e premissas','查看企业价值与计算条件','查看企業價值與計算條件'],
    '投資評価': ['Investment assessment','Evaluación de inversión','Avaliação do investimento','投资评估','投資評估'],
    '全44項目': ['All 44 criteria','Los 44 criterios','Todos os 44 critérios','全部44项指标','全部44項指標'],
    '企業ごとの評価を見る': ['View company assessment','Ver evaluación de la empresa','Ver avaliação da empresa','查看公司评估','查看公司評估'],
    'データ収録状況': ['Data coverage','Cobertura de datos','Cobertura de dados','数据收录情况','資料涵蓋情況'],
    '企業名・証券コードで検索': ['Search by company name or ticker','Buscar por nombre o símbolo','Buscar por nome ou ticker','按公司名称或代码搜索','按公司名稱或代碼搜尋'],
    '本文へ': ['Skip to content','Ir al contenido','Pular para o conteúdo','跳至正文','跳至正文'],
    '戻る': ['Back','Atrás','Voltar','返回','返回'],
    'メニュー': ['Menu','Menú','Menu','菜单','選單'],
    '前のページ': ['Previous page','Página anterior','Página anterior','上一页','上一頁'],
    '次のページ': ['Next page','Página siguiente','Próxima página','下一页','下一頁'],
    '読み込み中…': ['Loading…','Cargando…','Carregando…','正在加载…','載入中…'],
    'データを読み込んでいます…': ['Loading data…','Cargando datos…','Carregando dados…','正在加载数据…','正在載入資料…'],
    '取得に失敗しました': ['Could not retrieve data','No se pudieron obtener los datos','Não foi possível obter os dados','数据获取失败','資料讀取失敗'],
    '該当するデータがありません。': ['No matching data was found.','No se encontraron datos coincidentes.','Nenhum dado correspondente foi encontrado.','没有找到匹配的数据。','找不到相符的資料。'],
    '業界': ['Industry','Sector','Setor','行业','產業'],
    'グラフ': ['Chart','Gráfico','Gráfico','图表','圖表'],
    '金額（億円）': ['Amount (¥100 million)','Importe (100 millones de yenes)','Valor (¥100 milhões)','金额（亿日元）','金額（億日圓）'],
    '金額（百万米ドル）': ['Amount (US$ million)','Importe (millones de USD)','Valor (US$ milhões)','金额（百万美元）','金額（百萬美元）'],
    '前年同期比（％）': ['Year-over-year change (%)','Variación interanual (%)','Variação anual (%)','同比变化（%）','年增率（%）'],
    '前年同期比': ['Year over year','Interanual','Ano a ano','同比','年增率'],
    '表示業界のCSV保存': ['Download industry data (CSV)','Descargar datos del sector (CSV)','Baixar dados do setor (CSV)','下载行业数据（CSV）','下載產業資料（CSV）'],
    '業界を比べる': ['Compare industries','Comparar sectores','Comparar setores','比较行业','比較產業'],
    '比較項目': ['Metric','Indicador','Indicador','比较指标','比較指標'],
    '売上高': ['Revenue','Ingresos','Receita','营业收入','營業收入'],
    '営業利益': ['Operating profit','Beneficio operativo','Lucro operacional','营业利润','營業利益'],
    '経常利益': ['Ordinary profit','Beneficio ordinario','Lucro ordinário','经常利润','經常利益'],
    '税引後利益': ['After-tax profit','Beneficio después de impuestos','Lucro após impostos','税后利润','稅後利潤'],
    '設備投資': ['Capital investment','Inversión de capital','Investimento de capital','资本投资','資本支出'],
    '表示開始時点＝100': ['Index start to 100','Índice inicial = 100','Índice inicial = 100','起始值设为100','起始值設為100'],
    'CSV保存': ['Download CSV','Descargar CSV','Baixar CSV','下载 CSV','下載 CSV'],
    '検索': ['Search','Buscar','Buscar','搜索','搜尋'],
    '統計を探す': ['Explore statistics','Explorar estadísticas','Explorar estatísticas','查找统计数据','探索統計資料'],
    'テーマを選ぶか、キーワードで検索してください。': ['Choose a topic or search by keyword.','Elija un tema o busque por palabra clave.','Escolha um tema ou pesquise por palavra-chave.','选择主题或按关键词搜索。','選擇主題或以關鍵字搜尋。'],
    '表示期間': ['Date range','Período','Período','显示时间范围','顯示期間'],
    '全期間': ['All time','Todo el período','Todo o período','全部期间','全部期間'],
    '直近5年': ['Past 5 years','Últimos 5 años','Últimos 5 anos','最近5年','最近5年'],
    '直近10年': ['Past 10 years','Últimos 10 años','Últimos 10 anos','最近10年','最近10年'],
    '実数': ['Actual values','Valores reales','Valores reais','实际值','實際值'],
    '最新収録値': ['Latest available value','Último valor disponible','Último valor disponível','最新收录值','最新收錄值'],
    '期間': ['Period','Período','Período','期间','期間'],
    '値': ['Value','Valor','Valor','数值','數值'],
    '単位': ['Unit','Unidad','Unidade','单位','單位'],
    '区分': ['Category','Categoría','Categoria','类别','類別'],
    '数値表・出典': ['Data table & source','Tabla y fuente de datos','Tabela e fonte dos dados','数据表与来源','資料表與來源'],
    '元データ・対象範囲・読み方': ['Data, coverage & how to read','Datos, cobertura y guía','Dados, cobertura e instruções','原始数据、范围与读法','原始資料、範圍與讀法'],
    'データ欠損・取得失敗の監視': ['Data quality monitor','Monitor de calidad de datos','Monitor de qualidade dos dados','数据质量监测','資料品質監測'],
    '保存済みデータを再検査': ['Recheck saved data','Volver a comprobar los datos guardados','Verificar novamente os dados salvos','重新检查已保存数据','重新檢查已儲存資料'],
    '取得元・公表日・更新履歴': ['Sources, release dates & update history','Fuentes, fechas de publicación e historial','Fontes, datas de divulgação e histórico','来源、发布日期与更新记录','來源、發布日期與更新紀錄'],
    '公表機関の公表日、TODOROKIの取得・確認日時、数値の更新日時を区別します。未確認の日付は推定しません。': ['Release dates from the publisher, TODOROKI retrieval and review times, and data update times are shown separately. Unverified dates are not estimated.','Se muestran por separado las fechas de publicación, las horas de consulta y revisión de TODOROKI y las actualizaciones de datos. No se estiman fechas sin verificar.','As datas de divulgação, os horários de consulta e revisão da TODOROKI e as atualizações dos dados são apresentados separadamente. Datas não verificadas não são estimadas.','分别显示发布机构的发布日期、TODOROKI的获取与核对时间，以及数据更新时间。未核实的日期不会推测。','分別顯示發布機構的發布日期、TODOROKI的取得與核對時間，以及資料更新時間。未核實的日期不會推估。'],
    '出典・履歴を確認するデータ': ['Select data to review','Seleccione los datos que desea consultar','Selecione os dados que deseja conferir','选择要查看来源与记录的数据','選擇要查看來源與紀錄的資料'],
    '元の公表資料までたどれる経済データツール。': ['An economic data tool with traceable source publications.','Una herramienta de datos económicos con acceso a las publicaciones originales.','Uma ferramenta de dados econômicos com acesso às publicações originais.','可追溯至原始发布资料的经济数据工具。','可追溯至原始發布資料的經濟資料工具。'],
    '企業を見る前に、経済の流れを見る。業界の売上・利益・設備投資を、選ぶだけで確認。': ['Understand the economy behind businesses. Explore industry revenue, profits, and capital investment by selecting a category.','Comprenda el contexto económico de las empresas. Consulte ingresos, beneficios e inversión de capital por sector.','Entenda o contexto econômico das empresas. Explore receita, lucros e investimento de capital por setor.','先了解企业所处的经济环境。选择行业即可查看营业收入、利润和资本投资。','先了解企業所處的經濟環境。選擇產業即可查看營業收入、利潤與資本支出。'],
    'いま、どの業界が伸びている？': ['Which industries are growing?','¿Qué sectores están creciendo?','Quais setores estão crescendo?','哪些行业正在增长？','哪些產業正在成長？'],
    '米国の業界別・企業活動を確認': ['Explore U.S. industry activity','Consulte la actividad por sector en EE. UU.','Consulte a atividade por setor nos EUA','查看美国各行业企业活动','查看美國各產業企業活動'],
    '日本版とは対象・分類・会計項目が異なるため単純比較はできません。': ['Coverage, industry classifications, and accounting measures differ from the Japan data, so direct comparisons are not valid.','La cobertura, las clasificaciones sectoriales y las partidas contables difieren de los datos de Japón; no se deben comparar directamente.','A cobertura, as classificações setoriais e as rubricas contábeis diferem dos dados do Japão; não é possível comparar diretamente.','与日本数据的覆盖范围、行业分类和会计项目不同，因此不能直接比较。','與日本資料的涵蓋範圍、產業分類與會計項目不同，因此不能直接比較。']
    ,'通期決算を、企業ごとに見やすく。': ['Annual financial results, organized by company.','Resultados anuales organizados por empresa.','Resultados anuais organizados por empresa.','按公司整理年度财务业绩。','依公司整理年度財務業績。']
    ,'通期決算のみを使用します。各社の通期データは年1回を基本とし、収集中の過年度分は取得・照合できたものから追加します。決算期・更新日・出典と、各数値の「要確認」「計算保留」の注記をご確認ください。現在株価などの市場データは収録していません。': ['This tool uses annual financial statements only. Annual data is generally updated once a year; earlier periods are added after retrieval and verification. Check the fiscal period, update date, source, and any “verify” or “calculation withheld” notes. Current share prices and other market data are not included.','Esta herramienta solo utiliza estados financieros anuales. Los datos se actualizan normalmente una vez al año; los períodos anteriores se añaden tras su obtención y verificación. Compruebe el período fiscal, la fecha de actualización, la fuente y las notas de “verificación requerida” o “cálculo no disponible”. No se incluyen cotizaciones actuales ni otros datos de mercado.','Esta ferramenta usa somente demonstrações financeiras anuais. Os dados são atualizados, em geral, uma vez por ano; períodos anteriores são incluídos após coleta e conferência. Confira o período fiscal, a data de atualização, a fonte e as notas de “verificação necessária” ou “cálculo suspenso”. Cotações atuais e outros dados de mercado não estão incluídos.','本工具仅使用年度财务报表。各公司的年度数据通常每年更新一次；历史期间将在取得并核对后补充。请查看财务期间、更新时间、来源，以及“需核实”或“暂缓计算”备注。不收录当前股价等市场数据。','本工具僅使用年度財務報表。各公司的年度資料通常每年更新一次；歷史期間將在取得並核對後補充。請查看財務期間、更新日期、來源，以及「需核實」或「暫緩計算」備註。不收錄目前股價等市場資料。']
    ,'銘柄ごとに、確認できた通期データを表示します。未取得・未確認の数値はゼロに置き換えず、決算期や根拠資料とあわせてご確認ください。': ['Annual data is shown for each company when available and verified. Missing or unverified figures are not treated as zero; review them alongside the fiscal period and supporting filing.','Se muestran los datos anuales verificados disponibles para cada empresa. Los valores ausentes o sin verificar no se sustituyen por cero; revíselos junto con el período fiscal y el documento de respaldo.','Os dados anuais verificados disponíveis são exibidos para cada empresa. Valores ausentes ou não verificados não são tratados como zero; confira-os junto com o período fiscal e o documento de origem.','显示各公司已取得并核实的年度数据。缺失或未核实的数据不会按零处理，请结合财务期间和依据文件查看。','顯示各公司已取得並核實的年度資料。缺失或未核實的數值不會按零處理，請結合財務期間和依據文件查看。']
    ,'EDINETの有価証券報告書から、企業の通期業績・財務数値を確認できる参考ツールです。現在は検証中のβ版です。': ['A reference tool for reviewing annual performance and financial figures from Japanese EDINET securities reports. This beta is still being evaluated.','Herramienta de referencia para consultar resultados anuales y datos financieros de informes de valores de EDINET (Japón). Esta versión beta aún está en evaluación.','Ferramenta de referência para consultar resultados anuais e dados financeiros de relatórios da EDINET do Japão. Esta versão beta ainda está em avaliação.','本工具根据日本EDINET证券报告提供年度业绩和财务数据参考，目前仍处于验证阶段。','本工具根據日本EDINET證券報告提供年度業績與財務數據參考，目前仍在驗證中。']
    ,'SEC EDGARの通期決算を、日本株版と同じ画面・44項目・計算方法で確認できます。金額は百万米ドル、1株当たりは米ドル。未取得・未確認の項目は理由を表示します。収集済みデータを自動的に読み込みます。': ['Review annual SEC EDGAR filings using the same 44 criteria and calculation methods as the Japan Equity Lab. Amounts are in millions of U.S. dollars; per-share figures are in U.S. dollars. Reasons are shown for unavailable or unverified items. Available collected data loads automatically.','Consulte informes anuales de SEC EDGAR con los mismos 44 criterios y métodos de cálculo que el análisis de acciones de Japón. Los importes se expresan en millones de dólares estadounidenses y los valores por acción en dólares. Se indican los motivos de los datos ausentes o sin verificar. Los datos recopilados disponibles se cargan automáticamente.','Consulte relatórios anuais da SEC EDGAR com os mesmos 44 critérios e métodos de cálculo da ferramenta de ações do Japão. Os valores são expressos em milhões de dólares americanos, e os valores por ação, em dólares. Os motivos para itens ausentes ou não verificados são informados. Os dados coletados disponíveis são carregados automaticamente.','可用与日本股票工具相同的44项指标和计算方法查看SEC EDGAR年度报告。金额单位为百万美元，每股数据单位为美元。未取得或未核实的项目会说明原因。已收集的数据将自动载入。','可使用與日本股票工具相同的44項指標與計算方法查看SEC EDGAR年度報告。金額單位為百萬美元，每股數據單位為美元。未取得或未核實的項目會說明原因。已收集的資料將自動載入。']
    ,'米国の企業を、SEC提出書類の根拠とともに検索・比較できます。掲載範囲には限りがあり、未収録・未確認はゼロを意味しません。': ['Search and compare U.S. companies with supporting SEC filings. Coverage is limited; missing or unverified data does not mean zero.','Busque y compare empresas estadounidenses con sus informes de SEC como respaldo. La cobertura es limitada; la falta de datos o verificación no significa cero.','Pesquise e compare empresas dos EUA com os documentos da SEC como respaldo. A cobertura é limitada; dados ausentes ou não verificados não significam zero.','可依据SEC申报文件搜索和比较美国公司。收录范围有限；未收录或未核实不代表数值为零。','可依據SEC申報文件搜尋與比較美國公司。收錄範圍有限；未收錄或未核實不代表數值為零。']
    ,'国内の公的統計を公式API・統計局の公開CSVから順次収集し、提供される全期間のデータと改定履歴を保存します。取得に失敗した場合は保存済みデータを維持し、欠測値を補完しません。': ['Public statistics for Japan are collected from official APIs and Statistics Bureau CSV releases. Available time series and revision history are retained. If collection fails, the last saved data is kept; missing values are not filled.','Las estadísticas públicas de Japón se recopilan de API oficiales y archivos CSV de la Oficina de Estadística. Se conservan las series disponibles y el historial de revisiones. Si falla la recopilación, se mantienen los últimos datos guardados y no se rellenan los valores ausentes.','As estatísticas públicas do Japão são coletadas de APIs oficiais e arquivos CSV do Bureau de Estatística. As séries disponíveis e o histórico de revisões são preservados. Se a coleta falhar, os dados salvos anteriormente são mantidos e valores ausentes não são preenchidos.','日本公共统计数据通过官方API和统计局公开CSV逐步收集，并保存可提供的完整时间序列及修订记录。若收集失败，则保留已保存数据，不填补缺失值。','日本公共統計資料透過官方API與統計局公開CSV逐步收集，並保存可提供的完整時間序列及修訂紀錄。若收集失敗，則保留已儲存資料，不填補缺失值。']
    ,'公式データを業界・期間ごとに比較できます。金額は表示された通貨と単位のまま確認し、未収録期間や欠測をゼロとして扱わないでください。': ['Compare official figures by industry and period. Amounts remain in the displayed currency and unit; do not treat missing periods or values as zero.','Compare los datos oficiales por sector y período. Los importes se mantienen en la moneda y unidad indicadas; no trate los períodos ni valores ausentes como cero.','Compare os dados oficiais por setor e período. Os valores permanecem na moeda e unidade exibidas; não trate períodos ou valores ausentes como zero.','按行业和期间比较官方数据。金额保持页面显示的币种和单位；请勿将未收录期间或缺失值视为零。','依產業與期間比較官方資料。金額維持頁面所示幣別與單位；請勿將未收錄期間或缺失值視為零。']
    ,'統計の増減は、個別企業の業績や株価の上昇・下落を保証するものではありません。': ['Changes in statistics do not guarantee the performance or share price direction of any individual company.','Los cambios estadísticos no garantizan los resultados ni la dirección del precio de las acciones de ninguna empresa.','Variações nas estatísticas não garantem o desempenho nem a direção do preço das ações de uma empresa específica.','统计数据的变化不保证任何个别公司的业绩或股价方向。','統計資料的變化不保證任何個別公司的業績或股價方向。']
    ,'統計を検索': ['Search statistics','Buscar estadísticas','Pesquisar estatísticas','搜索统计数据','搜尋統計資料']
    ,'系列を検索': ['Search series','Buscar series','Pesquisar séries','搜索数据序列','搜尋資料序列']
    ,'データを取得': ['Load data','Obtener datos','Carregar dados','获取数据','取得資料']
    ,'検索結果がありません。キーワードを変えてください。': ['No results. Try a different keyword.','No hay resultados. Pruebe con otra palabra clave.','Nenhum resultado. Tente outra palavra-chave.','没有搜索结果，请更换关键词。','沒有搜尋結果，請更換關鍵字。']
    ,'米国経済を見える化｜TODOROKI': ['U.S. Economic Data | TODOROKI','Datos económicos de EE. UU. | TODOROKI','Dados econômicos dos EUA | TODOROKI','美国经济数据 | TODOROKI','美國經濟資料 | TODOROKI']
    ,'日本経済を見える化｜TODOROKI': ['Japan Economic Data | TODOROKI','Datos económicos de Japón | TODOROKI','Dados econômicos do Japão | TODOROKI','日本经济数据 | TODOROKI','日本經濟資料 | TODOROKI']
    ,'企業分析ツール β版｜TODOROKI': ['Japan Equity Research | TODOROKI','Análisis de acciones de Japón | TODOROKI','Análise de ações do Japão | TODOROKI','日本股票分析工具 | TODOROKI','日本股票分析工具 | TODOROKI']
    ,'米国企業分析ツール β版｜TODOROKI': ['U.S. Equity Research | TODOROKI','Análisis de acciones de EE. UU. | TODOROKI','Análise de ações dos EUA | TODOROKI','美国股票分析工具 | TODOROKI','美國股票分析工具 | TODOROKI']
    ,'日米の物価推移を比較する →': ['Compare inflation trends in Japan and the U.S. →','Comparar la evolución de los precios en Japón y EE. UU. →','Comparar a evolução dos preços no Japão e nos EUA →','比较日本与美国的物价走势 →','比較日本與美國的物價走勢 →']
    ,'クラウド収集状況': ['Cloud collection status','Estado de recopilación en la nube','Status da coleta na nuvem','云端采集状态','雲端蒐集狀態']
    ,'収集状況を確認しています…': ['Checking collection status…','Comprobando el estado de recopilación…','Verificando o status da coleta…','正在检查采集状态…','正在檢查蒐集狀態…']
    ,'企業活動 / 法人企業統計': ['Business activity / corporate statistics','Actividad empresarial / estadísticas corporativas','Atividade empresarial / estatísticas corporativas','企业活动 / 企业统计','企業活動 / 企業統計']
    ,'企業活動 / QUARTERLY FINANCIAL REPORT': ['Business activity / Quarterly Financial Report','Actividad empresarial / Quarterly Financial Report','Atividade empresarial / Quarterly Financial Report','企业活动 / 季度财务报告','企業活動 / 季度財務報告']
    ,'公式データを読み込んでいます…': ['Loading official data…','Cargando datos oficiales…','Carregando dados oficiais…','正在加载官方数据…','正在載入官方資料…']
    ,'収集済みの公式データを読み込んでいます…': ['Loading collected official data…','Cargando los datos oficiales recopilados…','Carregando os dados oficiais coletados…','正在加载已收集的官方数据…','正在載入已蒐集的官方資料…']
    ,'TODOROKIへ': ['TODOROKI home','Inicio de TODOROKI','Início da TODOROKI','返回 TODOROKI','返回 TODOROKI']
    ,'銘柄を探す →': ['Find a company →','Buscar una empresa →','Buscar uma empresa →','查找公司 →','搜尋公司 →']
    ,'データの出典・利用条件': ['Data sources & terms of use','Fuentes de datos y condiciones de uso','Fontes de dados e termos de uso','数据来源与使用条款','資料來源與使用條款']
    ,'元データ・対象範囲・読み方': ['Source data, coverage & how to read','Datos originales, cobertura y guía','Dados originais, cobertura e instruções','原始数据、覆盖范围与读法','原始資料、涵蓋範圍與讀法']
    ,'統計の実行状況': ['Statistics collection status','Estado de recopilación estadística','Status da coleta estatística','统计采集状态','統計蒐集狀態']
    ,'年初来': ['Year to date','Acumulado del año','Acumulado no ano','年初至今','年初至今']
    ,'四半期': ['Quarterly','Trimestral','Trimestral','季度','季度']
    ,'月次': ['Monthly','Mensual','Mensal','月度','月度']
    ,'年次': ['Annual','Anual','Anual','年度','年度']
    ,'金融・投資情報は参考資料です。最新の原資料を確認してください。': ['Financial and investment data are for reference. Consult the latest original filings.','Los datos financieros y de inversión son orientativos. Consulte los documentos originales más recientes.','Os dados financeiros e de investimento são apenas para referência. Consulte os documentos originais mais recentes.','金融与投资数据仅供参考，请查阅最新原始文件。','金融與投資資料僅供參考，請查閱最新原始文件。']
    ,'自分の判断を、数字で確かめる。': ['Check your own view against the numbers.','Contraste su análisis con los datos.','Compare sua avaliação com os números.','用数据检验自己的判断。','用數據檢驗自己的判斷。']
    ,'全収録銘柄・決算データ収録状況': ['Company and financial data coverage','Cobertura de empresas y datos financieros','Cobertura de empresas e dados financeiros','公司与财务数据收录情况','公司與財務資料涵蓋情況']
    ,'一覧には通期評価に取り込んだ決算期を表示します。原本PDFから追加した期は、各社の「提出書類で補完した決算データ」で数値と書類IDを確認できます。': ['This list shows fiscal periods included in the annual assessment. For periods added from original PDFs, review each company’s “filing-supported financial data” to see the figures and filing IDs.','La lista muestra los períodos fiscales incluidos en la evaluación anual. Para los períodos añadidos a partir de PDF originales, consulte los “datos financieros complementados con documentos presentados” de cada empresa para ver las cifras y los ID de los documentos.','Esta lista mostra os períodos fiscais incluídos na avaliação anual. Para períodos adicionados de PDFs originais, consulte os “dados financeiros complementados por documentos arquivados” de cada empresa para ver os valores e os IDs dos documentos.','此列表显示年度评估所采用的财务期间。由原始PDF补充的期间，可在各公司的“申报文件补充财务数据”中查看数值和文件ID。','此清單顯示年度評估所採用的財務期間。由原始PDF補充的期間，可在各公司的「申報文件補充財務資料」中查看數值與文件ID。']
    ,'業種未確認': ['Industry not verified','Sector sin verificar','Setor não verificado','行业未核实','產業未核實']
    ,'すべての業種': ['All industries','Todos los sectores','Todos os setores','所有行业','所有產業']
    ,'すべての銘柄': ['All companies','Todas las empresas','Todas as empresas','所有公司','所有公司']
    ,'通期10期を収録済み': ['10 annual periods available','10 períodos anuales disponibles','10 períodos anuais disponíveis','已收录10个年度期间','已收錄10個年度期間']
    ,'未反映の決算期あり': ['Some fiscal periods not yet included','Hay períodos fiscales pendientes de incluir','Há períodos fiscais ainda não incluídos','部分财务期间尚未收录','部分財務期間尚未收錄']
    ,'最新通期が未反映': ['Latest annual period not yet included','El último período anual aún no está incluido','O período anual mais recente ainda não foi incluído','最新年度期间尚未收录','最新年度期間尚未收錄']
    ,'主要財務項目の欠損あり': ['Missing key financial figures','Faltan cifras financieras clave','Faltam dados financeiros importantes','缺少主要财务数据','缺少主要財務資料']
    ,'並べ替え': ['Sort by','Ordenar por','Ordenar por','排序方式','排序方式']
    ,'証券コード': ['Ticker','Código bursátil','Código da ação','股票代码','股票代碼']
    ,'最新収録決算期': ['Latest fiscal period available','Último período fiscal disponible','Período fiscal mais recente disponível','最新收录财务期间','最新收錄財務期間']
    ,'最古収録決算期': ['Earliest fiscal period available','Primer período fiscal disponible','Período fiscal mais antigo disponível','最早收录财务期间','最早收錄財務期間']
    ,'収録期数': ['Periods available','Períodos disponibles','Períodos disponíveis','已收录期间数','已收錄期間數']
    ,'収録率': ['Coverage rate','Tasa de cobertura','Taxa de cobertura','收录率','收錄率']
    ,'44項目充足率': ['44-criteria completeness','Cobertura de los 44 criterios','Completude dos 44 critérios','44项指标完整度','44項指標完整度']
    ,'更新日時': ['Last updated','Última actualización','Última atualização','更新时间','更新時間']
    ,'昇順': ['Ascending','Ascendente','Crescente','升序','遞增']
    ,'降順': ['Descending','Descendente','Decrescente','降序','遞減']
    ,'決算データの収録状況を確認しています。': ['Checking financial data coverage…','Comprobando la cobertura de datos financieros…','Verificando a cobertura dos dados financeiros…','正在检查财务数据收录情况…','正在檢查財務資料涵蓋情況…']
    ,'収録状況を再取得': ['Refresh coverage','Actualizar cobertura','Atualizar cobertura','重新获取收录情况','重新取得涵蓋情況']
    ,'集計と状態の見方': ['How to read coverage and status','Cómo interpretar la cobertura y el estado','Como interpretar a cobertura e o status','收录统计与状态说明','涵蓋統計與狀態說明']
    ,'今後の決算発表予定': ['Upcoming earnings releases','Próximas publicaciones de resultados','Próximas divulgações de resultados','即将发布的财报','即將發布的財報']
    ,'発表予定月': ['Expected month','Mes previsto','Mês previsto','预计月份','預計月份']
    ,'今後1か月': ['Next month','Próximo mes','Próximo mês','未来一个月','未來一個月']
    ,'すべての月': ['All months','Todos los meses','Todos os meses','所有月份','所有月份']
    ,'収録した発表予定を確認しています。': ['Checking available earnings dates…','Comprobando las fechas de publicación disponibles…','Verificando as datas de divulgação disponíveis…','正在检查已收录的财报日程…','正在檢查已收錄的財報時程…']
    ,'概算時価総額 TOP10': ['Estimated market capitalization: Top 10','Capitalización bursátil estimada: Top 10','Valor de mercado estimado: Top 10','估算市值前10名','估算市值前10名']
    ,'売上高 TOP10': ['Revenue: Top 10','Ingresos: Top 10','Receita: Top 10','营业收入前10名','營業收入前10名']
    ,'詳細業界別TOP3': ['Top 3 by detailed industry','Top 3 por industria detallada','Top 3 por setor detalhado','细分行业前3名','細分產業前3名']
    ,'ランキングを読み込んでいます。': ['Loading rankings…','Cargando clasificaciones…','Carregando rankings…','正在加载排行榜…','正在載入排行榜…']
    ,'ランキング取得を再試行': ['Retry loading rankings','Reintentar la carga de clasificaciones','Tentar carregar os rankings novamente','重新获取排行榜','重新載入排行榜']
    ,'業種ランキングのデータを読み込んでいます。': ['Loading industry ranking data…','Cargando datos de clasificación por sector…','Carregando dados do ranking por setor…','正在加载行业排名数据…','正在載入產業排名資料…']
    ,'ポジティブ': ['Positive','Positivo','Positivo','正面','正面']
    ,'ネガティブ': ['Negative','Negativo','Negativo','负面','負面']
    ,'すべての要因': ['All factors','Todos los factores','Todos os fatores','所有因素','所有因素']
    ,'上昇・下落の両方': ['Both up and down','Al alza y a la baja','Altas e baixas','上涨与下跌','上漲與下跌']
    ,'株価カタリスト影響分析': ['Business impact analysis','Análisis del impacto en el negocio','Análise de impacto nos negócios','业务影响分析','業務影響分析']
    ,'事業への影響と株価の動きは別です。株価予測や売買推奨、銘柄ランキングではありません。': ['Business impact and share-price movement are different. This is not a stock-price forecast, trading recommendation, or company ranking.','El impacto empresarial y la evolución del precio de las acciones son distintos. Esto no es una previsión de precios, recomendación de inversión ni clasificación de empresas.','Impacto nos negócios e variação do preço das ações são coisas distintas. Isto não é previsão de preço, recomendação de negociação nem ranking de empresas.','业务影响与股价走势并不相同。本工具不提供股价预测、交易建议或公司排名。','業務影響與股價走勢並不相同。本工具不提供股價預測、交易建議或公司排名。']
    ,'指数（参考値）': ['Index (reference)','Índice (referencia)','Índice (referência)','指数（参考值）','指數（參考值）']
    ,'雇用': ['Employment','Empleo','Emprego','就业','就業']
    ,'GDP・企業利益': ['GDP & corporate profits','PIB y beneficios empresariales','PIB e lucros corporativos','GDP与企业利润','GDP與企業利潤']
    ,'金利': ['Interest rates','Tipos de interés','Taxas de juros','利率','利率']
    ,'マネー・鉱工業': ['Money & industrial production','Dinero y producción industrial','Moeda e produção industrial','货币与工业生产','貨幣與工業生產']
    ,'消費・住宅・貿易': ['Consumption, housing & trade','Consumo, vivienda y comercio','Consumo, habitação e comércio','消费、住房与贸易','消費、住宅與貿易']
    ,'保存済みデータを読み込み中…': ['Loading saved data…','Cargando datos guardados…','Carregando dados salvos…','正在加载已保存数据…','正在載入已儲存資料…']
    ,'保存済みデータの読み込みに失敗しました。': ['Could not load saved data.','No se pudieron cargar los datos guardados.','Não foi possível carregar os dados salvos.','已保存数据加载失败。','已儲存資料載入失敗。']
    ,'計算保留': ['Calculation withheld','Cálculo no disponible','Cálculo suspenso','暂缓计算','暫緩計算']
    ,'要確認': ['Needs verification','Requiere verificación','Precisa de conferência','需核实','需核實']
    ,'会社情報を読み込んでいます…': ['Loading company information…','Cargando información de la empresa…','Carregando informações da empresa…','正在加载公司信息…','正在載入公司資訊…']
    ,'財務データを読み込んでいます…': ['Loading financial data…','Cargando datos financieros…','Carregando dados financeiros…','正在加载财务数据…','正在載入財務資料…']
    ,'連結（ない場合は個別）': ['Consolidated (use standalone if unavailable)','Consolidado (usar datos individuales si no están disponibles)','Consolidado (usar individual se indisponível)','合并报表（无数据时使用单体数据）','合併報表（無資料時使用個體資料）']
    ,'連結（SEC開示）': ['Consolidated (SEC filing)','Consolidado (informe de SEC)','Consolidado (registro da SEC)','合并报表（SEC披露）','合併報表（SEC揭露）']
    ,'個別': ['Standalone','Individual','Individual','单体','個體']
    ,'連結': ['Consolidated','Consolidado','Consolidado','合并','合併']
    ,'当期純利益': ['Net income','Beneficio neto','Lucro líquido','净利润','淨利潤']
    ,'営業CF': ['Operating cash flow','Flujo de caja operativo','Fluxo de caixa operacional','经营现金流','營業現金流']
    ,'投資CF': ['Investing cash flow','Flujo de caja de inversión','Fluxo de caixa de investimento','投资现金流','投資現金流']
    ,'財務CF': ['Financing cash flow','Flujo de caja de financiación','Fluxo de caixa de financiamento','筹资现金流','籌資現金流']
  };
  const dictionary = Object.fromEntries(Object.entries(rows).map(([key, values]) => [key, values[column - 1]]));
  const supported = locale !== 'ja';
  document.documentElement.lang = locale === 'pt-BR' ? 'pt-BR' : locale === 'zh-CN' ? 'zh-CN' : locale === 'zh-TW' ? 'zh-TW' : locale;
  function translateText(text) {
    const trimmed = text.trim();
    if (!trimmed || !dictionary[trimmed]) return text;
    return text.replace(trimmed, dictionary[trimmed]);
  }
  function apply(root = document) {
    if (!supported) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      if (!node.__tdOriginal) node.__tdOriginal = node.nodeValue;
      const result = translateText(node.__tdOriginal);
      if (node.nodeValue !== result) node.nodeValue = result;
    }
    for (const el of root.querySelectorAll?.('[aria-label],[title],[placeholder]') || []) {
      for (const attr of ['aria-label', 'title', 'placeholder']) {
        if (!el.hasAttribute(attr)) continue;
        const original = el.getAttribute(`data-td-${attr}`) ?? el.getAttribute(attr);
        if (!el.hasAttribute(`data-td-${attr}`)) el.setAttribute(`data-td-${attr}`, original);
        const result = translateText(original);
        if (el.getAttribute(attr) !== result) el.setAttribute(attr, result);
      }
    }
  }
  const switcher = document.createElement('label');
  switcher.setAttribute('data-td-language-switcher', '');
  const languageLabels = {'ja':'言語','en':'Language','es':'Idioma','pt-BR':'Idioma','zh-CN':'语言','zh-TW':'語言'};
  switcher.innerHTML = `<span>${languageLabels[locale]}</span><select aria-label="${languageLabels[locale]}"></select>`;
  const select = switcher.querySelector('select');
  for (const [id, name] of languages) select.add(new Option(name, id, false, (localeAliases[id] || id) === locale));
  Object.assign(switcher.style, {position:'fixed',top:'10px',right:'12px',zIndex:'9999',display:'flex',alignItems:'center',gap:'7px',padding:'5px 8px',border:'1px solid #8b713c',borderRadius:'8px',background:'#111',color:'#f5e9c8',font:'12px system-ui,sans-serif'});
  Object.assign(select.style, {padding:'5px 7px',borderRadius:'5px',background:'#201b11',color:'#fff',border:'1px solid #655329',font:'12px system-ui,sans-serif'});
  document.body.append(switcher);
  select.addEventListener('change', () => {
    localStorage.setItem('todoroki-tool-language', select.value);
    const next = new URL(location.href);
    if (select.value === 'ja') next.searchParams.delete('lang'); else next.searchParams.set('lang', select.value);
    history.replaceState(history.state, '', next);
    location.reload();
  });
  if (supported) {
    apply();
    new MutationObserver(records => {
      for (const record of records) {
        if (record.type === 'childList') for (const node of record.addedNodes) if (node.nodeType === 1) apply(node);
        else if (record.type === 'characterData') {
          const node = record.target;
          const prior = record.oldValue ?? '';
          if (node.__tdOriginal && translateText(node.__tdOriginal) === prior && node.nodeValue !== prior) {
            node.__tdOriginal = node.nodeValue;
          } else if (dictionary[prior.trim()]) {
            node.__tdOriginal = prior;
          } else if (!node.__tdOriginal) {
            node.__tdOriginal = node.nodeValue;
          }
          const result = translateText(node.__tdOriginal);
          if (node.nodeValue !== result) node.nodeValue = result;
        }
      }
    }).observe(document.body, {subtree:true,childList:true,characterData:true,characterDataOldValue:true});
  }
})();
