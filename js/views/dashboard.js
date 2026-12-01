window.Views.dashboard = {
    render: async (container) => {
        const [todosLancamentos, bankAccounts, bankConnections] = await Promise.all([
            Store.get(KEYS.LANCAMENTOS) || [],
            Store.get(KEYS.BANK_ACCOUNTS) || [],
            Store.get(KEYS.BANK_CONNECTIONS) || []
        ]);

        // Helper para distinguir conta corrente/poupança de cartão de crédito
        const isCreditCardAccount = (acc) => {
            if (!acc) return false;
            if (acc.type === 'CREDIT' || acc.subtype === 'CREDIT_CARD') return true;
            const name = (acc.name || '').toLowerCase();
            return name.includes('gold') || name.includes('ourocard') || name.includes('cartão') || name.includes('cartao') || name.includes('credit card');
        };

        let totalBancario = 0;
        let totalFaturasCartoes = 0;
        if (bankAccounts && bankAccounts.length > 0) {
            bankAccounts.forEach(acc => {
                const bal = parseFloat(acc.balance_available) || parseFloat(acc.balance_current) || 0;
                if (isCreditCardAccount(acc)) {
                    totalFaturasCartoes += bal;
                } else {
                    totalBancario += bal;
                }
            });
        }
        
        container.innerHTML = `
            ${App.getFilterHTML()}
            <div id="dashboard-content"></div>
        `;
        
        const renderDashboard = () => {
            const lancamentos = App.applyFilters(todosLancamentos, 'data', ['descricao', 'categoria', 'forma']);
            const content = document.getElementById('dashboard-content');
            
            let receitas = 0;
            let despesas = 0;
            let despesasParaSaldo = 0;
            let qtdLancamentosOF = 0;

            lancamentos.forEach(l => {
                if (l.is_open_finance || l.bank_transaction_id) qtdLancamentosOF++;
                if (l.categoria === 'Transferência Interna') return; // Neutraliza transferência interna entre contas próprias
                const val = parseFloat(l.valor) || 0;
                if (l.tipo === 'receita') receitas += val;
                if (l.tipo === 'despesa') {
                    despesas += val;
                    if (l.forma !== 'Cartão de Crédito') {
                        despesasParaSaldo += val;
                    }
                }
            });

            // Se há contas bancárias conectadas via Open Finance, o saldo real é o saldo das contas correntes/poupança conectadas!
            const contasCorrentesConectadas = (bankAccounts || []).filter(a => !isCreditCardAccount(a));
            const temBancosConectados = contasCorrentesConectadas.length > 0;

            // Se o usuário importou um extrato com Saldo Atual definido, mantemos esse saldo sem descontar saídas antigas
            const extratoSaldoBase = (typeof window.getExtratoSaldoBase === 'function') ? window.getExtratoSaldoBase() : null;
            const activeFilterMonth = (App.globalFilters.ano && App.globalFilters.mes)
                ? `${App.globalFilters.ano}-${App.globalFilters.mes}`
                : '';
            const usaSaldoExtrato = Boolean(
                extratoSaldoBase &&
                !temBancosConectados &&
                !App.globalFilters.busca &&
                (!activeFilterMonth || !extratoSaldoBase.mes_ref || activeFilterMonth === extratoSaldoBase.mes_ref)
            );

            let saldoCalculado = receitas - despesasParaSaldo;
            if (usaSaldoExtrato) {
                let deltaPosterior = 0;
                const refTime = extratoSaldoBase.updated_at ? new Date(extratoSaldoBase.updated_at).getTime() : 0;
                todosLancamentos.forEach(l => {
                    if (l.categoria === 'Transferência Interna') return;
                    const createdMs = l.created_at ? new Date(l.created_at).getTime() : 0;
                    if (createdMs > refTime) {
                        const val = parseFloat(l.valor) || 0;
                        if (l.tipo === 'receita') deltaPosterior += val;
                        else if (l.tipo === 'despesa' && l.forma !== 'Cartão de Crédito') deltaPosterior -= val;
                    }
                });
                saldoCalculado = (parseFloat(extratoSaldoBase.saldo) || 0) + deltaPosterior;
            }

            const saldoConsolidado = temBancosConectados ? totalBancario : saldoCalculado;
            const economia = receitas > 0 ? (((receitas - despesas) / receitas) * 100).toFixed(1) : 0;

            window._resetExtratoSaldoBase = async () => {
                if (typeof window.clearExtratoSaldoBase === 'function') {
                    await window.clearExtratoSaldoBase();
                    Toast.info('Saldo voltou a ser calculado pelas movimentações.');
                    App.loadView('dashboard');
                }
            };

            // Marcadores de Limite de Gastos do Mês (Geral + Específicos)
            const limitsConfig = window.SpendingLimits ? window.SpendingLimits.get() : { geral: null, especificos: [] };
            const limitsProgress = window.SpendingLimits ? window.SpendingLimits.computeProgress(lancamentos, limitsConfig) : { geral: null, especificos: [] };
            const hasAnyLimit = Boolean(limitsProgress.geral || (limitsProgress.especificos && limitsProgress.especificos.length > 0));

            const buildLimitBarHtml = (label, icon, status, isMobile = false) => {
                const colorMap = {
                    ok: 'var(--primary)',
                    warning: '#f59e0b',
                    danger: 'var(--danger)'
                };
                const barColor = colorMap[status.state] || 'var(--primary)';
                const statusText = status.restante >= 0
                    ? `Restam ${App.formatCurrency(status.restante, isMobile)}`
                    : `Passou ${App.formatCurrency(Math.abs(status.restante), isMobile)}`;

                return `
                    <div class="spending-limit-item ${status.state === 'danger' ? 'is-over' : ''}">
                        <div class="spending-limit-top">
                            <span class="spending-limit-name"><i class="ph ${icon}" style="color: ${barColor};"></i> ${label}</span>
                            <span class="spending-limit-pct" style="color: ${barColor};">${status.pctRaw}%</span>
                        </div>
                        <div class="spending-limit-track">
                            <div class="spending-limit-fill" style="width: ${status.pct}%; background: ${barColor};"></div>
                        </div>
                        <div class="spending-limit-bottom">
                            <span>${App.formatCurrency(status.gasto, isMobile)} de ${App.formatCurrency(status.limite, isMobile)}</span>
                            <strong style="color: ${status.restante >= 0 ? 'var(--text-main)' : 'var(--danger)'};">${statusText}</strong>
                        </div>
                    </div>
                `;
            };

            const renderSpendingLimitsSection = (isMobile = false) => {
                if (!hasAnyLimit) {
                    return `
                        <div class="card mb-4 spending-limits-card spending-limits-empty">
                            <div class="spending-empty-row">
                                <div class="spending-empty-info">
                                    <div class="spending-empty-icon"><i class="ph ph-gauge"></i></div>
                                    <div>
                                        <strong>Marcador de Gastos do Mês</strong>
                                        <p class="text-muted">Defina um teto geral e limites específicos (ex: R$ 200 para iFood).</p>
                                    </div>
                                </div>
                                <button type="button" class="btn btn-primary btn-sm" onclick="window.SpendingLimits.openModal()">
                                    <i class="ph ph-plus"></i> Definir Limite
                                </button>
                            </div>
                        </div>
                    `;
                }

                return `
                    <div class="card mb-4 spending-limits-card">
                        <div class="flex justify-between items-center mb-3" style="gap: 10px;">
                            <div class="flex items-center gap-2">
                                <i class="ph ph-gauge text-primary" style="font-size: 20px;"></i>
                                <h3 style="margin: 0; font-size: ${isMobile ? '15px' : '16px'}; font-weight: 700;">Marcador de Gastos</h3>
                            </div>
                            <button type="button" class="btn-link-action" onclick="window.SpendingLimits.openModal()" style="display: inline-flex; align-items: center; gap: 4px;">
                                <i class="ph ph-sliders"></i> Configurar
                            </button>
                        </div>

                        ${limitsProgress.geral ? `
                            <div class="spending-geral-wrap mb-3">
                                ${buildLimitBarHtml('Limite Geral do Mês', 'ph-wallet', limitsProgress.geral, isMobile)}
                            </div>
                        ` : ''}

                        ${limitsProgress.especificos.length > 0 ? `
                            <div class="spending-specific-grid ${isMobile ? 'is-mobile' : ''}">
                                ${limitsProgress.especificos.map(item => buildLimitBarHtml(item.nome, 'ph-tag', item, isMobile)).join('')}
                            </div>
                        ` : ''}
                    </div>
                `;
            };

            // Barra de Detalhamento por Banco Conectado
            const bancosBreakdown = (bankConnections && bankConnections.length > 0) ? `
                <div class="card mb-4" style="padding: 12px 18px; background: rgba(26,29,36,0.6); border: 1px solid var(--border);">
                    <div class="flex justify-between items-center flex-wrap" style="gap: 12px;">
                        <div class="flex items-center gap-2">
                            <div style="width: 28px; height: 28px; border-radius: 6px; background: rgba(10,147,150,0.15); display: flex; align-items: center; justify-content: center; color: var(--primary);">
                                <i class="ph ph-bank" style="font-size: 16px;"></i>
                            </div>
                            <strong style="font-size: 13px;">Saldos por Instituição Conectada:</strong>
                        </div>
                        <div class="flex items-center gap-2 flex-wrap">
                            ${bankConnections.map(conn => {
                                const connAccs = bankAccounts.filter(a => a.bank_connection_id === conn.id);
                                const cashAccs = connAccs.filter(a => !isCreditCardAccount(a));
                                const cardAccs = connAccs.filter(a => isCreditCardAccount(a));
                                let connSaldo = 0;
                                let connFatura = 0;
                                cashAccs.forEach(a => connSaldo += (parseFloat(a.balance_available) || parseFloat(a.balance_current) || 0));
                                cardAccs.forEach(a => connFatura += (parseFloat(a.balance_available) || parseFloat(a.balance_current) || 0));

                                return `
                                    <div style="background: rgba(255,255,255,0.03); border: 1px solid var(--border); border-radius: 8px; padding: 6px 12px; display: flex; align-items: center; gap: 8px;">
                                        ${conn.institution_logo ? `<img src="${conn.institution_logo}" alt="${conn.institution_name}" style="width: 18px; height: 18px; border-radius: 4px; object-fit: contain;">` : '<i class="ph ph-bank text-primary"></i>'}
                                        <span style="font-size: 12px; color: var(--text-muted);">${conn.institution_name}:</span>
                                        <strong style="font-size: 13px;" class="${connSaldo >= 0 ? 'text-success' : 'text-danger'}">${App.formatCurrency(connSaldo)}</strong>
                                        ${connFatura > 0 ? `
                                            <span style="font-size: 11px; color: #e9c46a; margin-left: 2px;" title="Fatura de cartão">
                                                <i class="ph ph-credit-card"></i> ${App.formatCurrency(connFatura)}
                                            </span>
                                        ` : ''}
                                    </div>
                                `;
                            }).join('')}
                            <button class="btn btn-sm btn-outline" onclick="App.loadView('conexoes')" style="font-size: 11px; padding: 4px 10px; margin-left: 6px;">
                                <i class="ph ph-plus"></i> Gerenciar Bancos
                            </button>
                        </div>
                    </div>
                </div>
            ` : '';

            // Agrupar por mês para o gráfico de evolução
            const mesesMap = {};
            lancamentos.forEach(l => {
                if (!l.data) return;
                const mes = l.data.substring(0, 7); // "YYYY-MM"
                if (!mesesMap[mes]) mesesMap[mes] = { receita: 0, despesa: 0 };
                if (l.tipo === 'receita') mesesMap[mes].receita += parseFloat(l.valor) || 0;
                if (l.tipo === 'despesa') mesesMap[mes].despesa += parseFloat(l.valor) || 0;
            });

            const meses    = Object.keys(mesesMap).sort();
            const labelsEv = meses.map(m => {
                const [ano, mes] = m.split('-');
                return new Date(ano, parseInt(mes) - 1).toLocaleString('pt-BR', { month: 'short', year: '2-digit' });
            });
            const dataReceitas = meses.map(m => mesesMap[m].receita);
            const dataDespesas = meses.map(m => mesesMap[m].despesa);

            // Agrupar despesas por categoria para o gráfico de pizza
            const catMap = {};
            lancamentos.filter(l => l.tipo === 'despesa').forEach(l => {
                const cat = l.categoria || 'Outros';
                catMap[cat] = (catMap[cat] || 0) + (parseFloat(l.valor) || 0);
            });
            const catLabels = Object.keys(catMap);
            const catData   = Object.values(catMap);
            const catColors = ['#0a9396', '#2a9d8f', '#e9c46a', '#f4a261', '#e76f51', '#e63946', '#457b9d', '#a8dadc'];

            const semDados = lancamentos.length === 0;
            const isMasked = App.isValuesMasked ? App.isValuesMasked() : false;
            const user = window.Auth ? Auth.user : null;
            const userName = (typeof window.getUserDisplayName === 'function')
                ? window.getUserDisplayName()
                : (user?.user_metadata?.full_name || user?.user_metadata?.nome || 'Usuário');

            // Detecção de Filtro Ativo para UI Mobile
            let filterParts = [];
            if (App.globalFilters.mes) {
                const mesesNomes = {'01':'Jan','02':'Fev','03':'Mar','04':'Abr','05':'Mai','06':'Jun','07':'Jul','08':'Ago','09':'Set','10':'Out','11':'Nov','12':'Dez'};
                filterParts.push(mesesNomes[App.globalFilters.mes] || App.globalFilters.mes);
            }
            if (App.globalFilters.ano) filterParts.push(App.globalFilters.ano);
            if (App.globalFilters.busca) filterParts.push(`"${App.globalFilters.busca}"`);
            const filterLabel = filterParts.join(' • ');
            const hasFilterActive = filterParts.length > 0;

            // Mobile Bank Breakdown
            const mobileBancosBreakdown = (bankConnections && bankConnections.length > 0) ? `
                <div class="mobile-bancos-section mb-4">
                    <div class="flex justify-between items-center mb-2">
                        <span class="text-muted" style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em;">Bancos Conectados</span>
                        <button class="btn-link-action" onclick="App.loadView('conexoes')">Gerenciar</button>
                    </div>
                    <div class="mobile-bancos-scroll">
                        ${bankConnections.map(conn => {
                            const connAccs = bankAccounts.filter(a => a.bank_connection_id === conn.id);
                            const cashAccs = connAccs.filter(a => !isCreditCardAccount(a));
                            const cardAccs = connAccs.filter(a => isCreditCardAccount(a));
                            let connSaldo = 0;
                            let connFatura = 0;
                            cashAccs.forEach(a => connSaldo += (parseFloat(a.balance_available) || parseFloat(a.balance_current) || 0));
                            cardAccs.forEach(a => connFatura += (parseFloat(a.balance_available) || parseFloat(a.balance_current) || 0));

                            return `
                                <div class="mobile-banco-card">
                                    <div class="flex items-center gap-2 mb-2">
                                        ${conn.institution_logo ? `<img src="${conn.institution_logo}" alt="${conn.institution_name}" class="banco-logo-sm">` : '<i class="ph ph-bank text-primary"></i>'}
                                        <strong style="font-size: 13px;">${conn.institution_name}</strong>
                                    </div>
                                    <div class="banco-card-balance">
                                        <span class="text-muted" style="font-size: 11px;">Disponível</span>
                                        <span class="banco-balance-val ${connSaldo >= 0 ? 'text-success' : 'text-danger'}">${App.formatCurrency(connSaldo, true)}</span>
                                    </div>
                                    ${connFatura > 0 ? `
                                        <div class="banco-card-fatura mt-1">
                                            <span style="font-size: 10px; color: #e9c46a;"><i class="ph ph-credit-card"></i> Fatura: ${App.formatCurrency(connFatura, true)}</span>
                                        </div>
                                    ` : ''}
                                </div>
                            `;
                        }).join('')}
                    </div>
                </div>
            ` : '';

            // Mobile Recent Transactions
            const ordenadosRecentes = [...lancamentos].sort((a, b) => new Date(b.data + 'T00:00:00') - new Date(a.data + 'T00:00:00')).slice(0, 10);
            const mobileTxItemsHtml = ordenadosRecentes.length === 0
                ? `<div class="card text-center" style="padding: 24px; color: var(--text-muted); font-size: 13px;">Nenhuma movimentação no período.</div>`
                : ordenadosRecentes.map(l => {
                    const dt = l.data ? new Date(l.data + 'T00:00:00').toLocaleDateString('pt-BR') : '-';
                    const isRec = l.tipo === 'receita';
                    const isTransfer = l.categoria === 'Transferência Interna';
                    const sign = isTransfer ? '' : (isRec ? '+' : '-');
                    const colorClass = isTransfer ? 'text-primary' : (isRec ? 'text-success' : 'text-danger');
                    const catStyle = App.getCategoryIcon(l.categoria);
                    const ofBadge = (l.is_open_finance || l.bank_transaction_id) ? `<span class="badge-of-mini"><i class="ph ph-bank"></i></span>` : '';

                    return `
                        <div class="mobile-tx-item" onclick="App.openTxDetailModal('${l.id}')">
                            <div class="tx-item-icon" style="background: ${catStyle.bg}; color: ${catStyle.color};">
                                <i class="ph ${catStyle.icon}"></i>
                            </div>
                            <div class="tx-item-content">
                                <div class="tx-item-title-row">
                                    <span class="tx-item-title">${l.descricao} ${ofBadge}</span>
                                    <span class="tx-item-val ${colorClass}">
                                        ${sign} ${App.formatCurrency(l.valor, true)}
                                    </span>
                                </div>
                                <div class="tx-item-meta-row">
                                    <span class="tx-item-meta">${dt} • ${l.categoria || 'Geral'}</span>
                                    <span class="tx-item-forma">${l.forma || 'Pix'}</span>
                                </div>
                            </div>
                        </div>
                    `;
                }).join('');

            content.innerHTML = `
                <!-- Versão Desktop (Preservada integralmente) -->
                <div class="desktop-dashboard">
                    <div class="grid grid-4 mb-4">
                        <div class="card">
                            <div class="flex justify-between items-center mb-2">
                                <span class="text-muted" style="font-size: 13px;">${temBancosConectados ? 'Saldo Bancário Consolidado' : 'Saldo Atual'}</span>
                                <i class="ph ${temBancosConectados ? 'ph-vault' : 'ph-wallet'} text-primary" style="font-size: 24px"></i>
                            </div>
                            <h2 class="${saldoConsolidado >= 0 ? 'text-success' : 'text-danger'}" style="font-size: 28px">${App.formatCurrency(saldoConsolidado)}</h2>
                            ${usaSaldoExtrato ? `
                                <span class="text-muted" style="font-size: 11.5px; margin-top: 6px; display: flex; align-items: center; justify-content: space-between; gap: 6px;">
                                    <span><i class="ph ph-file-text text-primary"></i> Baseado no extrato importado</span>
                                    <button type="button" onclick="window._resetExtratoSaldoBase()" style="background: none; border: none; color: var(--text-muted); cursor: pointer; font-size: 11px; text-decoration: underline;" title="Voltar ao cálculo automático">Recalcular</button>
                                </span>
                            ` : ''}
                            ${temBancosConectados ? `
                                <span class="text-muted" style="font-size: 12px; margin-top: 4px; display: flex; align-items: center; gap: 4px;">
                                    <i class="ph ph-bank text-primary"></i> ${contasCorrentesConectadas.length} ${contasCorrentesConectadas.length === 1 ? 'conta em banco' : 'contas em bancos'}
                                </span>
                                ${totalFaturasCartoes > 0 ? `
                                    <span style="font-size: 11px; color: #e9c46a; margin-top: 2px; display: flex; align-items: center; gap: 4px;" title="Total em aberto nos cartões de crédito Open Finance">
                                        <i class="ph ph-credit-card"></i> Faturas: ${App.formatCurrency(totalFaturasCartoes)}
                                    </span>
                                ` : ''}
                            ` : ''}
                        </div>

                        <div class="card">
                            <div class="flex justify-between items-center mb-2">
                                <span class="text-muted" style="font-size: 13px;">Total de Receitas</span>
                                <i class="ph ph-arrow-circle-up text-success" style="font-size: 24px"></i>
                            </div>
                            <h2 style="font-size: 28px">${App.formatCurrency(receitas)}</h2>
                            <span class="text-muted" style="font-size: 12px; margin-top: 4px; display: block;">
                                ${qtdLancamentosOF > 0 ? 'Bancos conectados + manuais' : 'Entradas no período'}
                            </span>
                        </div>

                        <div class="card">
                            <div class="flex justify-between items-center mb-2">
                                <span class="text-muted" style="font-size: 13px;">Total de Despesas</span>
                                <i class="ph ph-arrow-circle-down text-danger" style="font-size: 24px"></i>
                            </div>
                            <h2 style="font-size: 28px">${App.formatCurrency(despesas)}</h2>
                            <span class="text-muted" style="font-size: 12px; margin-top: 4px; display: block;">
                                ${qtdLancamentosOF > 0 ? 'Bancos conectados + manuais' : 'Saídas no período'}
                            </span>
                        </div>

                        <div class="card">
                            <div class="flex justify-between items-center mb-2">
                                <span class="text-muted" style="font-size: 13px;">Taxa de Economia</span>
                                <i class="ph ph-chart-line-up text-primary" style="font-size: 24px"></i>
                            </div>
                            <h2 style="font-size: 28px">${economia}%</h2>
                            <span class="text-muted" style="font-size: 12px; margin-top: 4px; display: block;">
                                ${receitas >= despesas ? 'Economia positiva' : 'Despesas superam receitas'}
                            </span>
                        </div>
                    </div>

                    ${bancosBreakdown}

                    ${renderSpendingLimitsSection(false)}

                    <div class="grid grid-2">
                        <div class="card">
                            <h3 class="mb-4">Evolução Mensal</h3>
                            ${semDados
                                ? `<div style="text-align:center; padding: 40px 0; color: var(--text-muted)">
                                       <i class="ph ph-chart-bar" style="font-size: 48px; opacity: 0.3"></i>
                                       <p style="margin-top: 12px">Nenhum lançamento encontrado para os filtros atuais.</p>
                                   </div>`
                                : `<canvas id="chartEvolucao"></canvas>`
                            }
                        </div>
                        <div class="card">
                            <h3 class="mb-4">Despesas por Categoria</h3>
                            ${catLabels.length === 0
                                ? `<div style="text-align:center; padding: 40px 0; color: var(--text-muted)">
                                       <i class="ph ph-chart-pie" style="font-size: 48px; opacity: 0.3"></i>
                                       <p style="margin-top: 12px">Nenhuma despesa encontrada para os filtros atuais.</p>
                                   </div>`
                                : `<canvas id="chartDespesas"></canvas>`
                            }
                        </div>
                    </div>

                    <!-- Tabela de Movimentações na Dashboard Principal -->
                    <div class="card mt-4">
                        <div class="flex justify-between items-center mb-4 flex-wrap" style="gap: 12px;">
                            <div>
                                <h3 style="font-size: 18px; font-weight: 700; margin: 0; display: flex; align-items: center; gap: 8px;">
                                    <i class="ph ph-receipt text-primary"></i> Movimentações Recentes & Valores
                                </h3>
                                <p class="text-muted" style="font-size: 13px; margin: 2px 0 0 0;">
                                    Extrato consolidado de receitas, despesas e lançamentos do Open Finance
                                </p>
                            </div>
                            <div class="flex items-center gap-2">
                                <span class="badge" style="background: rgba(10,147,150,0.15); color: var(--primary);">
                                    ${lancamentos.length} movimentações no período
                                </span>
                                <button class="btn btn-sm btn-outline" onclick="App.loadView('lancamentos')" style="font-size: 12px; display: flex; align-items: center; gap: 6px;">
                                    <span>Ver Todos</span> <i class="ph ph-arrow-right"></i>
                                </button>
                            </div>
                        </div>

                        <div class="table-container">
                            <table>
                                <thead>
                                    <tr>
                                        <th>Data</th>
                                        <th>Descrição</th>
                                        <th>Categoria</th>
                                        <th>Forma de Pagamento</th>
                                        <th>Tipo</th>
                                        <th style="text-align: right;">Valor</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    ${(() => {
                                        if (lancamentos.length === 0) {
                                            return `<tr><td colspan="6" style="text-align: center; padding: 32px 0;" class="text-muted">Nenhuma movimentação encontrada para os filtros atuais.</td></tr>`;
                                        }
                                        const ordenados = [...lancamentos].sort((a, b) => new Date(b.data + 'T00:00:00') - new Date(a.data + 'T00:00:00')).slice(0, 25);
                                        return ordenados.map(l => {
                                            const dataFormatada = new Date(l.data + 'T00:00:00').toLocaleDateString('pt-BR');
                                            const isCredit = l.tipo === 'receita';
                                            const isTransfer = l.categoria === 'Transferência Interna';
                                            const badgeClass = isTransfer ? 'badge' : (isCredit ? 'badge-success' : 'badge-danger');
                                            const colorClass = isTransfer ? 'text-primary' : (isCredit ? 'text-success' : 'text-danger');
                                            const tipoLabel = isTransfer ? 'Transferência' : (isCredit ? 'Receita' : 'Despesa');
                                            const styleBadge = isTransfer ? 'style="background: rgba(10,147,150,0.2); color: var(--primary);"' : '';
                                            const ofBadge = (l.is_open_finance || l.bank_transaction_id) 
                                                ? `<span class="badge" style="background: rgba(10,147,150,0.15); color: var(--primary); font-size: 10px; margin-left: 6px;" title="Importado via Open Finance"><i class="ph ph-bank"></i> Open Finance</span>` 
                                                : '';
                                            const cartaoNome = l.cartao_nome ? ` (${l.cartao_nome})` : '';

                                            return `
                                                <tr>
                                                    <td style="white-space: nowrap;">${dataFormatada}</td>
                                                    <td><strong>${l.descricao}</strong> ${ofBadge}</td>
                                                    <td><span class="badge" style="background: rgba(255,255,255,0.05); color: var(--text-main);">${l.categoria || 'Geral'}</span></td>
                                                    <td>${l.forma || 'Outro'}${cartaoNome}</td>
                                                    <td><span class="badge ${badgeClass}" ${styleBadge}>${tipoLabel}</span></td>
                                                    <td style="text-align: right;" class="${colorClass}"><strong>${App.formatCurrency(l.valor)}</strong></td>
                                                </tr>
                                            `;
                                        }).join('');
                                    })()}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>

                <!-- Nova Interface Mobile First (Exclusiva para Celulares) -->
                <div class="mobile-dashboard">
                    <!-- Top User Header Mobile (Visual Limpo Estilo App de Banco) -->
                    <div class="mobile-user-header mb-3">
                        <div class="mobile-user-info">
                            <span class="mobile-user-greeting">Olá, ${userName}</span>
                            <span class="mobile-user-status"><span class="dot-online"></span> FinApp Conectado</span>
                        </div>
                        <div class="mobile-user-actions">
                            <button class="btn-icon-circle ${hasFilterActive ? 'has-filter-active' : ''}" onclick="App.openMobileFilterModal()" title="Filtrar Período">
                                <i class="ph ${hasFilterActive ? 'ph-funnel-simple-fill' : 'ph-funnel-simple'}"></i>
                                ${hasFilterActive ? '<span class="filter-badge-dot"></span>' : ''}
                            </button>
                            <button class="btn-icon-circle" onclick="App.toggleMaskValues()" title="${isMasked ? 'Mostrar Valores' : 'Ocultar Valores'}">
                                <i class="ph ${isMasked ? 'ph-eye' : 'ph-eye-slash'}"></i>
                            </button>
                            <button class="btn-icon-circle highlight-sparkle" onclick="App.loadView('intelligence')" title="FinApp Intelligence">
                                <i class="ph-fill ph-sparkle"></i>
                            </button>
                        </div>
                    </div>

                    ${hasFilterActive ? `
                        <div class="mobile-active-filter-row mb-3">
                            <span class="mobile-filter-chip" onclick="App.openMobileFilterModal()">
                                <i class="ph-bold ph-calendar"></i>
                                <span>${filterLabel}</span>
                                <i class="ph ph-caret-down"></i>
                            </span>
                            <button class="btn-clear-mobile-filter" onclick="App.clearMobileFilters()" title="Remover filtro">
                                <i class="ph ph-x"></i>
                            </button>
                        </div>
                    ` : ''}

                    <!-- Hero Balance Card Mobile -->
                    <div class="mobile-hero-card mb-4">
                        <div class="hero-top-row">
                            <span class="hero-label">${temBancosConectados ? 'Saldo Consolidado' : 'Saldo Disponível'}</span>
                            <span class="hero-badge ${saldoConsolidado >= 0 ? 'badge-pos' : 'badge-neg'}">
                                ${economia}% economia
                            </span>
                        </div>
                        <div class="hero-main-balance">
                            <h1 class="${saldoConsolidado >= 0 ? 'text-success' : 'text-danger'}">
                                ${App.formatCurrency(saldoConsolidado, true)}
                            </h1>
                            ${usaSaldoExtrato ? `
                                <div style="display: flex; align-items: center; gap: 8px; margin-top: 4px; font-size: 11.5px; color: var(--text-muted);">
                                    <span><i class="ph ph-file-text text-primary"></i> Saldo do extrato importado</span>
                                    <button type="button" onclick="window._resetExtratoSaldoBase()" style="background: rgba(255,255,255,0.06); border: 1px solid var(--border); color: var(--text-muted); border-radius: 6px; padding: 1px 6px; font-size: 10.5px; cursor: pointer;">Recalcular</button>
                                </div>
                            ` : ''}
                        </div>
                        <div class="hero-sub-stats">
                            <div class="hero-stat-col">
                                <div class="stat-icon-wrap stat-inc">
                                    <i class="ph-bold ph-arrow-up-right"></i>
                                </div>
                                <div>
                                    <span class="stat-label">Receitas</span>
                                    <strong class="stat-val text-success">${App.formatCurrency(receitas, true)}</strong>
                                </div>
                            </div>
                            <div class="hero-stat-divider"></div>
                            <div class="hero-stat-col">
                                <div class="stat-icon-wrap stat-exp">
                                    <i class="ph-bold ph-arrow-down-right"></i>
                                </div>
                                <div>
                                    <span class="stat-label">Despesas</span>
                                    <strong class="stat-val text-danger">${App.formatCurrency(despesas, true)}</strong>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- Quick Action Shortcuts Mobile -->
                    <div class="mobile-quick-actions mb-4">
                        <button class="mobile-action-pill pill-despesa" onclick="App.openQuickAddModal('despesa')">
                            <div class="action-icon-circle icon-despesa"><i class="ph-bold ph-minus"></i></div>
                            <span>Despesa</span>
                        </button>
                        <button class="mobile-action-pill pill-receita" onclick="App.openQuickAddModal('receita')">
                            <div class="action-icon-circle icon-receita"><i class="ph-bold ph-plus"></i></div>
                            <span>Receita</span>
                        </button>
                        <button class="mobile-action-pill" onclick="App.loadView('intelligence')">
                            <div class="action-icon-circle icon-ia"><i class="ph-fill ph-sparkle"></i></div>
                            <span>Assistente</span>
                        </button>
                        <button class="mobile-action-pill" onclick="App.loadView('contas')">
                            <div class="action-icon-circle icon-contas"><i class="ph-bold ph-receipt"></i></div>
                            <span>Contas</span>
                        </button>
                        <button class="mobile-action-pill" onclick="App.loadView('cartoes')">
                            <div class="action-icon-circle icon-cartoes"><i class="ph-bold ph-credit-card"></i></div>
                            <span>Cartões</span>
                        </button>
                    </div>

                    <!-- Instituições Conectadas Mobile -->
                    ${mobileBancosBreakdown}

                    <!-- Marcador de Gastos do Mês Mobile -->
                    ${renderSpendingLimitsSection(true)}

                    <!-- Gráfico de Categorias Mobile -->
                    <div class="card mb-4 mobile-chart-box">
                        <div class="flex justify-between items-center mb-3">
                            <h3 style="font-size: 15px; margin: 0; font-weight: 700;">Despesas por Categoria</h3>
                            <button class="btn-link-action" onclick="App.loadView('relatorios')">Ver Análises</button>
                        </div>
                        ${catLabels.length === 0
                            ? `<p class="text-muted text-center" style="padding: 24px 0; font-size: 13px;">Nenhuma despesa registrada.</p>`
                            : `<div style="height: 220px; position: relative;"><canvas id="chartDespesasMobile"></canvas></div>`
                        }
                    </div>

                    <!-- Lista de Movimentações Mobile (Cards Nativos) -->
                    <div class="mobile-tx-section mb-4">
                        <div class="flex justify-between items-center mb-3">
                            <h3 style="font-size: 15px; margin: 0; font-weight: 700;">Últimas Movimentações</h3>
                            <button class="btn-link-action" onclick="App.loadView('lancamentos')">Ver todas <i class="ph ph-caret-right"></i></button>
                        </div>
                        <div class="mobile-tx-list">
                            ${mobileTxItemsHtml}
                        </div>
                    </div>

                    <!-- Rodapé Mobile Informativo com Espaço Seguro -->
                    <div class="mobile-app-footer">
                        <div class="mobile-footer-pill">
                            <i class="ph-fill ph-wallet" style="color: var(--primary);"></i>
                            <span>FinApp • Seu império financeiro sob controle</span>
                        </div>
                    </div>
                </div>
            `;

            // Renderizar gráficos apenas com dados reais
            setTimeout(() => {
                const isLight = document.body.classList.contains('light-mode');
                const chartTextColor = isLight ? '#0d1117' : '#f8f9fa';
                const chartGridColor = isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.05)';
                const chartTickColor = isLight ? '#5a6473' : '#adb5bd';

                if (!semDados && document.getElementById('chartEvolucao')) {
                    new Chart(document.getElementById('chartEvolucao'), {
                        type: 'bar',
                        data: {
                            labels: labelsEv,
                            datasets: [
                                { label: 'Receitas', data: dataReceitas, backgroundColor: '#2a9d8f', borderRadius: 4 },
                                { label: 'Despesas', data: dataDespesas, backgroundColor: '#e63946', borderRadius: 4 }
                            ]
                        },
                        options: {
                            responsive: true,
                            scales: {
                                y: { grid: { color: chartGridColor }, ticks: { color: chartTickColor } },
                                x: { grid: { color: chartGridColor }, ticks: { color: chartTickColor } }
                            },
                            plugins: { legend: { labels: { color: chartTextColor } } },
                            animation: { duration: 300 } // Animação mais rápida ao filtrar
                        }
                    });
                }

                if (catLabels.length > 0 && document.getElementById('chartDespesas')) {
                    new Chart(document.getElementById('chartDespesas'), {
                        type: 'doughnut',
                        data: {
                            labels: catLabels,
                            datasets: [{
                                data: catData,
                                backgroundColor: catColors.slice(0, catLabels.length),
                                borderWidth: 0
                            }]
                        },
                        options: {
                            responsive: true,
                            plugins: { legend: { position: 'right', labels: { color: chartTextColor } } },
                            animation: { duration: 300 }
                        }
                    });
                }

                if (catLabels.length > 0 && document.getElementById('chartDespesasMobile')) {
                    new Chart(document.getElementById('chartDespesasMobile'), {
                        type: 'doughnut',
                        data: {
                            labels: catLabels,
                            datasets: [{
                                data: catData,
                                backgroundColor: catColors.slice(0, catLabels.length),
                                borderWidth: 0
                            }]
                        },
                        options: {
                            responsive: true,
                            maintainAspectRatio: false,
                            plugins: {
                                legend: {
                                    position: 'bottom',
                                    labels: {
                                        color: chartTextColor,
                                        boxWidth: 10,
                                        padding: 8,
                                        font: { size: 10 }
                                    }
                                }
                            },
                            animation: { duration: 300 }
                        }
                    });
                }
            }, 50);
        };

        App.bindFilters(renderDashboard);
        renderDashboard();
    }
};
