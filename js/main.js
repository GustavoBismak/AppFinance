window.getUserDisplayName = () => {
    try {
        const cached = localStorage.getItem('finapp_user_display_name') || localStorage.getItem('finapp_user_name');
        if (cached && cached.trim() && !cached.includes('@')) {
            return cached.trim();
        }
    } catch (e) {}

    const user = window.Auth?.user;
    const meta = user?.user_metadata;
    const metaName = meta?.full_name || meta?.name || meta?.nome || meta?.display_name;
    if (metaName && typeof metaName === 'string' && metaName.trim() && !metaName.includes('@')) {
        return metaName.trim();
    }

    try {
        const domInput = document.getElementById('nome-usuario');
        if (domInput && domInput.value && domInput.value.trim() && !domInput.value.includes('@')) {
            return domInput.value.trim();
        }
    } catch (e) {}

    return 'Usuário';
};

window.getUserAvatarUrl = () => {
    const user = window.Auth?.user;
    const metaAvatar = user?.user_metadata?.avatar_url;
    if (metaAvatar && typeof metaAvatar === 'string' && metaAvatar.trim()) {
        return metaAvatar.trim();
    }

    if (user?.id) {
        try {
            const cachedAvatar = localStorage.getItem(`finapp_user_avatar_${user.id}`);
            if (cachedAvatar && cachedAvatar.trim()) {
                return cachedAvatar.trim();
            }
        } catch (e) {}
    }

    const displayName = window.getUserDisplayName();
    const initial = (displayName && displayName !== 'Usuário')
        ? displayName.charAt(0).toUpperCase()
        : (user?.email ? user.email.charAt(0).toUpperCase() : 'U');
    return `https://ui-avatars.com/api/?name=${encodeURIComponent(initial)}&background=0a9396&color=fff&size=128`;
};

window.updateHeaderAvatar = () => {
    const avatarEl = document.getElementById('header-avatar');
    if (avatarEl) {
        avatarEl.src = window.getUserAvatarUrl();
    }
};

window.getExtratoSaldoBase = () => {
    const user = window.Auth?.user;
    const metaSaldo = user?.user_metadata?.extrato_saldo_base;
    if (metaSaldo && typeof metaSaldo === 'object' && metaSaldo.saldo !== undefined && metaSaldo.saldo !== null) {
        return metaSaldo;
    }
    if (user?.id) {
        try {
            const raw = localStorage.getItem(`finapp_extrato_saldo_${user.id}`);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && parsed.saldo !== undefined && parsed.saldo !== null) return parsed;
            }
        } catch (_) {}
    }
    return null;
};

window.saveExtratoSaldoBase = async (saldo, mesRef, serverRefTimestamp) => {
    const user = window.Auth?.user;
    if (!user || isNaN(parseFloat(saldo))) return false;
    const refIso = serverRefTimestamp
        ? new Date(new Date(serverRefTimestamp).getTime() + 1000).toISOString()
        : new Date(Date.now() + 10000).toISOString();
    const payload = {
        saldo: parseFloat(saldo),
        mes_ref: mesRef || '',
        updated_at: refIso
    };
    try { localStorage.setItem(`finapp_extrato_saldo_${user.id}`, JSON.stringify(payload)); } catch (_) {}
    try {
        const { data, error } = await supabaseClient.auth.updateUser({
            data: { extrato_saldo_base: payload }
        });
        if (!error && data?.user) {
            Auth.user = data.user;
        }
    } catch (e) {
        console.warn('[ExtratoSaldoBase] Erro ao salvar no metadata:', e);
    }
    return true;
};

window.clearExtratoSaldoBase = async () => {
    const user = window.Auth?.user;
    if (user?.id) {
        try { localStorage.removeItem(`finapp_extrato_saldo_${user.id}`); } catch (_) {}
    }
    try {
        const { data, error } = await supabaseClient.auth.updateUser({
            data: { extrato_saldo_base: null }
        });
        if (!error && data?.user) {
            Auth.user = data.user;
        }
    } catch (_) {}
};

window.SpendingLimits = {
    normalize: (str) => String(str || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim(),

    get: () => {
        const user = window.Auth?.user;
        const meta = user?.user_metadata?.spending_limits;
        if (meta && typeof meta === 'object') {
            return {
                geral: (meta.geral !== undefined && meta.geral !== null && !isNaN(parseFloat(meta.geral))) ? parseFloat(meta.geral) : null,
                especificos: Array.isArray(meta.especificos) ? meta.especificos : []
            };
        }
        if (user?.id) {
            try {
                const raw = localStorage.getItem(`finapp_spending_limits_${user.id}`);
                if (raw) {
                    const parsed = JSON.parse(raw);
                    return {
                        geral: (parsed?.geral !== undefined && parsed?.geral !== null && !isNaN(parseFloat(parsed.geral))) ? parseFloat(parsed.geral) : null,
                        especificos: Array.isArray(parsed?.especificos) ? parsed.especificos : []
                    };
                }
            } catch (_) {}
        }
        return { geral: null, especificos: [] };
    },

    save: async (limits) => {
        const user = window.Auth?.user;
        if (!user) return false;
        const clean = {
            geral: (limits.geral !== null && limits.geral !== '' && !isNaN(parseFloat(limits.geral)) && parseFloat(limits.geral) > 0)
                ? parseFloat(limits.geral)
                : null,
            especificos: Array.isArray(limits.especificos)
                ? limits.especificos.filter(x => x && x.nome && parseFloat(x.limite) > 0).map(x => ({
                    id: x.id || ('lim_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6)),
                    nome: String(x.nome).trim(),
                    limite: parseFloat(x.limite)
                }))
                : []
        };
        try { localStorage.setItem(`finapp_spending_limits_${user.id}`, JSON.stringify(clean)); } catch (_) {}
        try {
            const { data, error } = await supabaseClient.auth.updateUser({
                data: { spending_limits: clean }
            });
            if (error) throw error;
            if (data?.user) Auth.user = data.user;
        } catch (err) {
            console.warn('[SpendingLimits] Erro ao sincronizar metadata:', err);
        }
        return clean;
    },

    computeProgress: (lancamentos, limits) => {
        const norm = window.SpendingLimits.normalize;
        const despesasReais = (lancamentos || []).filter(l => l.tipo === 'despesa' && l.categoria !== 'Transferência Interna');
        const totalGastoGeral = despesasReais.reduce((acc, l) => acc + (parseFloat(l.valor) || 0), 0);

        const buildStatus = (gasto, limite) => {
            const pctRaw = limite > 0 ? (gasto / limite) * 100 : 0;
            const pct = Math.min(pctRaw, 100);
            const restante = limite - gasto;
            let state = 'ok';
            if (pctRaw >= 100) state = 'danger';
            else if (pctRaw >= 75) state = 'warning';
            return { gasto, limite, pct: pct.toFixed(1), pctRaw: pctRaw.toFixed(0), restante, state };
        };

        const aliasMap = {
            ifood: ['ifood', 'ifd*', 'ifd ', 'i food', 'if00d', '1food', 'pag*ifood', 'mp *ifood'],
            uber: ['uber', 'uber *', 'uber trip', 'uber eats'],
            mercadolivre: ['mercadolivre', 'mercado livre', 'mp *mercado'],
            delivery: ['delivery', 'ifood', 'ifd*', 'rappi', 'ubereats', 'ze delivery']
        };

        const geral = limits.geral > 0 ? buildStatus(totalGastoGeral, limits.geral) : null;
        const especificos = (limits.especificos || []).map(item => {
            const termo = norm(item.nome);
            const termoCompact = termo.replace(/\s+/g, '');
            const aliases = aliasMap[termoCompact] || [termo];

            const gastoItem = despesasReais.reduce((acc, l) => {
                const descNorm = norm(l.descricao);
                const catNorm = norm(l.categoria);
                const matched = aliases.some(a => descNorm.includes(a) || catNorm.includes(a))
                    || descNorm.includes(termo)
                    || catNorm.includes(termo);
                if (matched) {
                    return acc + (parseFloat(l.valor) || 0);
                }
                return acc;
            }, 0);
            return { ...item, ...buildStatus(gastoItem, parseFloat(item.limite)) };
        });

        return { geral, especificos };
    },

    openModal: async () => {
        const modal = document.getElementById('modal-spending-limits');
        if (!modal) return;
        await window.SpendingLimits.renderModalBody();
        modal.style.display = 'flex';
        document.body.style.overflow = 'hidden';
        setTimeout(() => modal.classList.add('is-open'), 10);
    },

    closeModal: () => {
        const modal = document.getElementById('modal-spending-limits');
        if (!modal) return;
        modal.classList.remove('is-open');
        document.body.style.overflow = '';
        setTimeout(() => { modal.style.display = 'none'; }, 250);
    },

    renderModalBody: async () => {
        const body = document.getElementById('spending-limits-body');
        if (!body) return;
        const limits = window.SpendingLimits.get();
        let categoriasUser = [];
        try {
            const cats = await Store.get(KEYS.CATEGORIAS) || [];
            categoriasUser = cats.map(c => c.nome);
        } catch (_) {}

        const sugestoes = [...new Set(['iFood', 'Uber', 'Supermercado', 'Lazer', 'Farmácia', 'Delivery', ...categoriasUser])].slice(0, 10);

        body.innerHTML = `
            <div class="spending-modal-section">
                <div class="spending-section-title">
                    <i class="ph ph-gauge" style="color: var(--primary);"></i>
                    <span>Limite Geral do Mês</span>
                </div>
                <p class="text-muted" style="font-size: 12.5px; margin: 0 0 10px 0;">
                    Quanto no máximo você deseja gastar no mês somando todas as despesas.
                </p>
                <div class="spending-inline-form">
                    <input type="number" step="0.01" inputmode="decimal" id="limit-geral-input" class="input-control" value="${limits.geral || ''}" placeholder="Ex: 3000,00">
                    <button type="button" class="btn btn-primary" id="btn-save-geral-limit">Salvar</button>
                    ${limits.geral ? `<button type="button" class="btn btn-outline" id="btn-clear-geral-limit" title="Remover limite geral"><i class="ph ph-trash"></i></button>` : ''}
                </div>
            </div>

            <hr style="border: none; border-top: 1px solid var(--border); margin: 16px 0;">

            <div class="spending-modal-section">
                <div class="spending-section-title">
                    <i class="ph ph-tag" style="color: #f5cb5c;"></i>
                    <span>Limite Específico (ex: R$ 200 para iFood)</span>
                </div>
                <p class="text-muted" style="font-size: 12.5px; margin: 0 0 10px 0;">
                    Digite um nome, loja, app ou categoria para o FinApp somar automaticamente seus gastos com ele.
                </p>
                <div class="spending-suggestions mb-2">
                    ${sugestoes.map(s => `<button type="button" class="spending-chip-sug" data-val="${s}">${s}</button>`).join('')}
                </div>
                <form id="form-add-specific-limit" class="spending-specific-form">
                    <input type="text" id="limit-spec-nome" class="input-control" placeholder="Ex: iFood, Uber, Lazer..." required>
                    <input type="number" step="0.01" inputmode="decimal" id="limit-spec-valor" class="input-control" placeholder="Valor (R$)" required>
                    <button type="submit" class="btn btn-primary"><i class="ph ph-plus"></i> Adicionar</button>
                </form>

                <div class="spending-list-manage mt-3">
                    ${limits.especificos.length === 0
                        ? '<p class="text-muted text-center" style="font-size: 12.5px; padding: 12px 0;">Nenhum marcador específico criado ainda.</p>'
                        : limits.especificos.map(item => `
                            <div class="spending-manage-row">
                                <div>
                                    <strong>${item.nome}</strong>
                                    <span class="text-muted" style="font-size: 12px; display: block;">Limite: ${App.formatCurrency(item.limite)} / mês</span>
                                </div>
                                <button type="button" class="btn btn-del-specific-limit" data-id="${item.id}" style="padding: 6px 10px; background: rgba(230,57,70,0.1); color: var(--danger); border-radius: 8px; border: none; cursor: pointer;">
                                    <i class="ph ph-trash"></i>
                                </button>
                            </div>
                        `).join('')
                    }
                </div>
            </div>
        `;

        // Chips de sugestão
        body.querySelectorAll('.spending-chip-sug').forEach(chip => {
            chip.addEventListener('click', () => {
                const input = document.getElementById('limit-spec-nome');
                if (input) {
                    input.value = chip.dataset.val;
                    document.getElementById('limit-spec-valor')?.focus();
                }
            });
        });

        // Salvar Geral
        document.getElementById('btn-save-geral-limit')?.addEventListener('click', async () => {
            const rawVal = document.getElementById('limit-geral-input')?.value;
            const parsed = parseFloat(rawVal);
            if (!parsed || parsed <= 0) {
                Toast.warning('Informe um valor válido maior que zero.');
                return;
            }
            const cur = window.SpendingLimits.get();
            await window.SpendingLimits.save({ ...cur, geral: parsed });
            Toast.success('Limite geral do mês salvo!');
            await window.SpendingLimits.renderModalBody();
            if (App.currentView === 'dashboard') App.loadView('dashboard');
        });

        // Remover Geral
        document.getElementById('btn-clear-geral-limit')?.addEventListener('click', async () => {
            const cur = window.SpendingLimits.get();
            await window.SpendingLimits.save({ ...cur, geral: null });
            Toast.info('Limite geral removido.');
            await window.SpendingLimits.renderModalBody();
            if (App.currentView === 'dashboard') App.loadView('dashboard');
        });

        // Adicionar Específico
        document.getElementById('form-add-specific-limit')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const nome = document.getElementById('limit-spec-nome').value.trim();
            const valor = parseFloat(document.getElementById('limit-spec-valor').value);
            if (!nome || !valor || valor <= 0) {
                Toast.warning('Preencha o nome e um limite válido.');
                return;
            }
            const cur = window.SpendingLimits.get();
            const normName = window.SpendingLimits.normalize(nome);
            const existingIdx = cur.especificos.findIndex(x => window.SpendingLimits.normalize(x.nome) === normName);
            if (existingIdx >= 0) {
                cur.especificos[existingIdx].limite = valor;
                cur.especificos[existingIdx].nome = nome;
            } else {
                cur.especificos.push({
                    id: 'lim_' + Date.now(),
                    nome,
                    limite: valor
                });
            }
            await window.SpendingLimits.save(cur);
            Toast.success(`Marcador "${nome}" (${App.formatCurrency(valor)}) salvo!`);
            await window.SpendingLimits.renderModalBody();
            if (App.currentView === 'dashboard') App.loadView('dashboard');
        });

        // Remover Específico
        body.querySelectorAll('.btn-del-specific-limit').forEach(btn => {
            btn.addEventListener('click', async () => {
                const id = btn.dataset.id;
                const cur = window.SpendingLimits.get();
                cur.especificos = cur.especificos.filter(x => String(x.id) !== String(id));
                await window.SpendingLimits.save(cur);
                Toast.info('Marcador removido.');
                await window.SpendingLimits.renderModalBody();
                if (App.currentView === 'dashboard') App.loadView('dashboard');
            });
        });
    }
};

const App = {
    currentView: 'dashboard',

    titulos: {
        dashboard: 'Dashboard',
        intelligence: 'FinApp Intelligence',
        lancamentos: 'Lançamentos',
        conexoes: 'Contas Conectadas',
        contas: 'Contas a Pagar',
        cartoes: 'Cartões',
        veiculo: 'Veículo',
        investimentos: 'Investimentos',
        metas: 'Metas',
        relatorios: 'Relatórios',
        conta: 'Minha Conta',
        configuracoes: 'Configurações',
        admin: 'Administração SaaS'
    },

    subtitulos: {
        dashboard: 'Acompanhe os principais indicadores das suas finanças, movimentações e orçamento em um só lugar.',
        intelligence: 'Converse com o assistente financeiro e analise seus gastos e simulações em tempo real.',
        lancamentos: 'Registre, importe extratos ou leia notas fiscais e gerencie todo o seu histórico financeiro.',
        conexoes: 'Gerencie seus bancos e cartões sincronizados.',
        contas: 'Controle boletos, vencimentos e contas fixas mensais sem perder nenhum prazo.',
        cartoes: 'Acompanhe limites, faturas em aberto e compras parceladas nos seus cartões.',
        veiculo: 'Registre abastecimentos, manutenções e despesas do seu veículo.',
        investimentos: 'Monitore seus aportes, rentabilidade e evolução patrimonial.',
        metas: 'Acompanhe seus objetivos financeiros e prazos planejados.',
        relatorios: 'Visualize comparativos mensais, categorias e métricas detalhadas.',
        conta: 'Gerencie sua foto, dados pessoais, assinatura e segurança da conta.',
        configuracoes: 'Personalize categorias, preferências de exibição e tema do aplicativo.',
        admin: 'Painel administrativo de usuários e assinaturas do SaaS.'
    },

    init: async () => {
        App.bindNavigation();
        await App.loadView(App.currentView);
    },

    openMobileMenu: () => {
        document.getElementById('sidebar')?.classList.add('open');
        document.getElementById('sidebar-backdrop')?.classList.add('active');
    },

    closeMobileMenu: () => {
        document.getElementById('sidebar')?.classList.remove('open');
        document.getElementById('sidebar-backdrop')?.classList.remove('active');
    },

    toggleMobileMenu: () => {
        const sidebar = document.getElementById('sidebar');
        if (sidebar && sidebar.classList.contains('open')) {
            App.closeMobileMenu();
        } else {
            App.openMobileMenu();
        }
    },

    bindNavigation: () => {
        // Navegação via Sidebar e Bottom Nav
        document.querySelectorAll('.nav-item, .bottom-nav-item[data-view]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const view = e.currentTarget.dataset.view;
                if (!view) return;
                App.loadView(view);
                App.closeMobileMenu();
            });
        });

        // Controles de abertura e fechamento do menu no celular
        document.getElementById('btn-mobile-menu')?.addEventListener('click', () => {
            App.toggleMobileMenu();
        });

        document.getElementById('btn-close-sidebar')?.addEventListener('click', () => {
            App.closeMobileMenu();
        });

        document.getElementById('sidebar-backdrop')?.addEventListener('click', () => {
            App.closeMobileMenu();
        });

        document.getElementById('btn-bottom-menu')?.addEventListener('click', () => {
            App.toggleMobileMenu();
        });

        // Recolher/Expandir sidebar no desktop
        const appContainer = document.getElementById('app-container');
        const btnCollapse = document.getElementById('btn-toggle-sidebar-collapse');
        try {
            if (localStorage.getItem('finapp_sidebar_collapsed') === 'true' && appContainer) {
                appContainer.classList.add('sidebar-collapsed');
            }
        } catch (_) {}

        btnCollapse?.addEventListener('click', () => {
            if (!appContainer) return;
            const collapsed = appContainer.classList.toggle('sidebar-collapsed');
            try { localStorage.setItem('finapp_sidebar_collapsed', String(collapsed)); } catch (_) {}
        });

        // Adiciona tooltip title para quando o menu estiver recolhido
        document.querySelectorAll('.sidebar-nav .nav-item').forEach(btn => {
            const label = btn.textContent.replace(/\s+/g, ' ').trim();
            if (!btn.title && label) btn.title = label;
        });
    },

    loadView: async (viewName) => {
        // SaaS: Verificação de acesso Premium
        const proViews = ['conexoes', 'contas', 'cartoes', 'veiculo', 'investimentos', 'metas', 'relatorios'];
        if (proViews.includes(viewName)) {
            const isVipUser = Auth.user?.email?.toLowerCase().trim() === 'bismakgustavo3@gmail.com';
            const isAdmin = window.Views?.admin?.isAdmin === true;
            const isPro = window.Subscription?.isPro ? window.Subscription.isPro() : (window.Subscription?.current?.plans?.slug === 'pro');
            // Bloquear acesso se não for PRO, não for admin e não for VIP
            if (!isPro && !isAdmin && !isVipUser) {
                document.getElementById('premium-modal').style.display = 'flex';
                
                // Reverter a seleção visual para a aba atual
                document.querySelectorAll('.nav-item').forEach(b => {
                    b.classList.toggle('active', b.dataset.view === App.currentView);
                });
                document.querySelectorAll('.bottom-nav-item').forEach(b => {
                    b.classList.toggle('active', b.dataset.view === App.currentView);
                });
                
                return;
            }
        }

        App.currentView = viewName;
        const container = document.getElementById('view-container');
        const title     = document.getElementById('page-title');

        // Sincronizar classes ativas tanto no sidebar quanto no bottom nav
        document.querySelectorAll('.nav-item').forEach(b => {
            b.classList.toggle('active', b.dataset.view === viewName);
        });
        document.querySelectorAll('.bottom-nav-item').forEach(b => {
            b.classList.toggle('active', b.dataset.view === viewName);
        });

        // Atualiza título e subtítulo da página
        if (title) title.textContent = App.titulos[viewName] || viewName;
        const subtitle = document.getElementById('page-subtitle');
        if (subtitle) subtitle.textContent = App.subtitulos[viewName] || '';
        App.closeMobileMenu();

        // Rola conteúdo para o topo e atualiza classe da view ativa
        if (container) {
            container.className = 'view-container view-' + viewName;
            container.scrollTop = 0;
        }

        // Estado de carregamento — centralizado na tela
        container.innerHTML = `
            <div style="
                position: fixed;
                inset: 0;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                z-index: 999;
                pointer-events: none;
            ">
                <i class="ph ph-spinner ph-spin" style="font-size: 36px; color: var(--primary);"></i>
                <p style="margin-top: 14px; color: var(--text-muted); font-size: 14px; font-weight: 500;">Carregando dados</p>
            </div>`;

        // Chama a view se ela existir
        if (window.Views && window.Views[viewName]) {
            try {
                await window.Views[viewName].render(container);
                if (window.CustomSelect) {
                    window.CustomSelect.init();
                }
            } catch (err) {
                console.error('Erro ao renderizar view:', viewName, err);
                container.innerHTML = `
                    <div class="card">
                        <p class="text-danger">
                            <i class="ph ph-warning-circle"></i>
                            Erro ao carregar os dados: ${err.message}
                        </p>
                    </div>`;
                Toast.error('Erro ao carregar aba: ' + (err.message || viewName));
            }
        } else {
            container.innerHTML = `
                <div class="card" style="text-align:center; padding: 60px">
                    <i class="ph ph-hammer" style="font-size: 48px; color: var(--text-muted)"></i>
                    <h3 style="color: var(--text-muted); margin-top: 16px">Aba em desenvolvimento</h3>
                    <p class="text-muted">${viewName}</p>
                </div>`;
        }
    },

    isValuesMasked: () => {
        return localStorage.getItem('finapp_mask_values') === 'true';
    },

    toggleMaskValues: () => {
        const current = App.isValuesMasked();
        localStorage.setItem('finapp_mask_values', current ? 'false' : 'true');
        App.loadView(App.currentView);
    },

    formatCurrency: (value, allowMask = false) => {
        if (allowMask && App.isValuesMasked()) {
            return '••••••';
        }
        return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value || 0);
    },

    getCategoryIcon: (catName) => {
        const cat = (catName || '').toLowerCase().trim();
        if (cat.includes('aliment') || cat.includes('comida') || cat.includes('mercado') || cat.includes('restaurante') || cat.includes('lanche')) {
            return { icon: 'ph-fork-knife', bg: 'rgba(255, 159, 67, 0.15)', color: '#ff9f43' };
        }
        if (cat.includes('transp') || cat.includes('uber') || cat.includes('combust') || cat.includes('gasolina') || cat.includes('carro') || cat.includes('moto')) {
            return { icon: 'ph-car', bg: 'rgba(84, 160, 255, 0.15)', color: '#54a0ff' };
        }
        if (cat.includes('moradia') || cat.includes('aluguel') || cat.includes('casa') || cat.includes('luz') || cat.includes('agua') || cat.includes('água') || cat.includes('energia')) {
            return { icon: 'ph-house', bg: 'rgba(95, 39, 205, 0.15)', color: '#a29bfe' };
        }
        if (cat.includes('lazer') || cat.includes('viagem') || cat.includes('festa') || cat.includes('cinema') || cat.includes('passeio') || cat.includes('jogo')) {
            return { icon: 'ph-game-controller', bg: 'rgba(243, 104, 224, 0.15)', color: '#f368e0' };
        }
        if (cat.includes('saude') || cat.includes('saúde') || cat.includes('farm') || cat.includes('medic') || cat.includes('médic') || cat.includes('hospital')) {
            return { icon: 'ph-first-aid', bg: 'rgba(238, 82, 83, 0.15)', color: '#ee5253' };
        }
        if (cat.includes('salario') || cat.includes('salário') || cat.includes('renda') || cat.includes('receita') || cat.includes('pagamento')) {
            return { icon: 'ph-wallet', bg: 'rgba(42, 157, 143, 0.15)', color: '#2a9d8f' };
        }
        if (cat.includes('invest') || cat.includes('poupanca') || cat.includes('poupança') || cat.includes('aplicacao') || cat.includes('rendimento')) {
            return { icon: 'ph-trend-up', bg: 'rgba(10, 147, 150, 0.15)', color: '#0a9396' };
        }
        if (cat.includes('cartao') || cat.includes('cartão') || cat.includes('fatura') || cat.includes('credito') || cat.includes('crédito')) {
            return { icon: 'ph-credit-card', bg: 'rgba(245, 203, 92, 0.15)', color: '#f5cb5c' };
        }
        if (cat.includes('transferencia') || cat.includes('transferência') || cat.includes('ted') || cat.includes('doc')) {
            return { icon: 'ph-arrows-left-right', bg: 'rgba(10, 147, 150, 0.15)', color: '#0a9396' };
        }
        return { icon: 'ph-tag', bg: 'rgba(255, 255, 255, 0.08)', color: 'var(--text-muted)' };
    },

    currentQuickAddType: 'despesa',

    setQuickAddType: (type) => {
        App.currentQuickAddType = type;
        const btnDesp = document.getElementById('btn-type-despesa');
        const btnRec = document.getElementById('btn-type-receita');
        const title = document.getElementById('quick-add-title');
        const notaWrap = document.getElementById('quick-add-nota-wrap');
        if (type === 'despesa') {
            btnDesp?.classList.add('active-despesa');
            btnRec?.classList.remove('active-receita');
            if (title) title.textContent = 'Nova Despesa';
            if (notaWrap) notaWrap.style.display = 'block';
        } else {
            btnRec?.classList.add('active-receita');
            btnDesp?.classList.remove('active-despesa');
            if (title) title.textContent = 'Nova Receita';
            if (notaWrap) notaWrap.style.display = 'none';
        }
    },

    openQuickAddModal: async (type = 'despesa') => {
        const modal = document.getElementById('modal-quick-add-mobile');
        if (!modal) return;

        App.setQuickAddType(type);

        // Preenche data com a data atual (YYYY-MM-DD)
        const dateInput = document.getElementById('quick-add-data');
        if (dateInput) {
            dateInput.value = new Date().toISOString().split('T')[0];
        }

        // Limpa campos
        const valInput = document.getElementById('quick-add-valor');
        if (valInput) valInput.value = '';
        const descInput = document.getElementById('quick-add-desc');
        if (descInput) descInput.value = '';

        // Carrega categorias do Store
        const catSelect = document.getElementById('quick-add-cat');
        if (catSelect) {
            const cats = await Store.get(KEYS.CATEGORIAS) || [];
            const defaults = ['Alimentação', 'Moradia', 'Transporte', 'Lazer', 'Saúde', 'Salário', 'Investimentos', 'Outros'];
            const list = cats.length > 0 ? cats.map(c => c.nome) : defaults;
            catSelect.innerHTML = list.map(c => `<option value="${c}">${c}</option>`).join('');
        }

        modal.style.display = 'flex';
        setTimeout(() => {
            modal.classList.add('is-open');
            valInput?.focus();
        }, 10);
    },

    closeQuickAddModal: () => {
        const modal = document.getElementById('modal-quick-add-mobile');
        if (!modal) return;
        modal.classList.remove('is-open');
        setTimeout(() => {
            modal.style.display = 'none';
        }, 250);
    },

    triggerMobileImport: (mode) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.style.display = 'none';
        if (mode === 'nota') {
            input.accept = 'image/*';
            input.setAttribute('capture', 'environment');
        } else {
            input.accept = '.pdf,.ofx,.qfx,.csv,.txt,.xlsx,.xls,application/pdf,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel';
        }
        document.body.appendChild(input);
        input.addEventListener('change', async (e) => {
            const file = e.target.files?.[0];
            input.remove();
            if (!file) return;

            App.closeQuickAddModal();
            if (App.currentView !== 'lancamentos') {
                await App.loadView('lancamentos');
            }
            if (mode === 'nota' && typeof window._processScanNotaFile === 'function') {
                window._processScanNotaFile(file);
            } else if (typeof window._processImportExtratoFile === 'function') {
                window._processImportExtratoFile(file);
            }
        });
        input.click();
    },

    handleQuickAddSubmit: async () => {
        const btn = document.getElementById('btn-quick-add-submit');
        const valor = parseFloat(document.getElementById('quick-add-valor').value);
        const desc = document.getElementById('quick-add-desc').value.trim();
        const cat = document.getElementById('quick-add-cat').value;
        const forma = document.getElementById('quick-add-forma').value;
        const data = document.getElementById('quick-add-data').value;
        const tipo = App.currentQuickAddType;

        if (!valor || valor <= 0) {
            Toast.warning('Informe um valor válido.');
            return;
        }
        if (!desc) {
            Toast.warning('Informe uma descrição.');
            return;
        }

        if (btn) {
            btn.disabled = true;
            btn.innerHTML = '<i class="ph ph-spinner ph-spin"></i> Salvando...';
        }

        try {
            const novo = {
                data: data || new Date().toISOString().split('T')[0],
                descricao: desc,
                categoria: cat,
                tipo: tipo,
                valor: valor,
                forma: forma
            };

            await Store.insert(KEYS.LANCAMENTOS, novo);
            Toast.success(tipo === 'receita' ? 'Receita cadastrada com sucesso!' : 'Despesa cadastrada com sucesso!');
            App.closeQuickAddModal();
            App.loadView(App.currentView);
        } catch (err) {
            console.error('Erro ao salvar lançamento:', err);
            Toast.error('Erro ao salvar: ' + err.message);
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = '<i class="ph ph-check-bold"></i> Salvar Lançamento';
            }
        }
    },

    openTxDetailModal: async (txId) => {
        const modal = document.getElementById('modal-tx-detail-mobile');
        const body = document.getElementById('tx-detail-body');
        if (!modal || !body) return;

        const lancamentos = await Store.get(KEYS.LANCAMENTOS) || [];
        const tx = lancamentos.find(x => x.id == txId);
        if (!tx) {
            Toast.error('Lançamento não encontrado.');
            return;
        }

        const isRec = tx.tipo === 'receita';
        const isTransfer = tx.categoria === 'Transferência Interna';
        const color = isTransfer ? 'var(--primary)' : (isRec ? 'var(--success)' : 'var(--danger)');
        const sign = isTransfer ? '' : (isRec ? '+' : '-');
        const dtFormatted = tx.data ? new Date(tx.data + 'T00:00:00').toLocaleDateString('pt-BR') : '-';
        const catStyle = App.getCategoryIcon(tx.categoria);

        body.innerHTML = `
            <div class="tx-detail-hero">
                <div class="tx-detail-badge" style="background: ${catStyle.bg}; color: ${catStyle.color};">
                    <i class="ph ${catStyle.icon}"></i>
                </div>
                <h2 style="color: ${color}; font-size: 28px; margin: 10px 0 4px 0;">${sign} ${App.formatCurrency(tx.valor)}</h2>
                <span class="badge ${isRec ? 'badge-success' : 'badge-danger'}">${isRec ? 'Receita' : 'Despesa'}</span>
            </div>

            <div class="tx-detail-fields">
                <div class="tx-detail-row">
                    <span class="text-muted"><i class="ph ph-text-t"></i> Descrição</span>
                    <strong>${tx.descricao}</strong>
                </div>
                <div class="tx-detail-row">
                    <span class="text-muted"><i class="ph ph-tag"></i> Categoria</span>
                    <strong>${tx.categoria || 'Geral'}</strong>
                </div>
                <div class="tx-detail-row">
                    <span class="text-muted"><i class="ph ph-calendar"></i> Data</span>
                    <strong>${dtFormatted}</strong>
                </div>
                <div class="tx-detail-row">
                    <span class="text-muted"><i class="ph ph-credit-card"></i> Pagamento</span>
                    <strong>${tx.forma || 'Pix'}${tx.cartao_nome ? ` (${tx.cartao_nome})` : ''}</strong>
                </div>
                ${(tx.is_open_finance || tx.bank_transaction_id) ? `
                <div class="tx-detail-row">
                    <span class="text-muted"><i class="ph ph-bank"></i> Origem</span>
                    <span class="badge" style="background: rgba(10,147,150,0.15); color: var(--primary);">Open Finance</span>
                </div>
                ` : ''}
            </div>

            <div class="tx-detail-actions mt-4">
                <button type="button" class="btn btn-outline btn-block text-danger" onclick="App.deleteLancamento('${tx.id}')">
                    <i class="ph ph-trash"></i> Excluir Lançamento
                </button>
            </div>
        `;

        modal.style.display = 'flex';
        setTimeout(() => modal.classList.add('is-open'), 10);
    },

    closeTxDetailModal: () => {
        const modal = document.getElementById('modal-tx-detail-mobile');
        if (!modal) return;
        modal.classList.remove('is-open');
        setTimeout(() => {
            modal.style.display = 'none';
        }, 250);
    },

    deleteLancamento: async (id) => {
        if (!confirm('Deseja realmente excluir este lançamento?')) return;
        try {
            await Store.delete(KEYS.LANCAMENTOS, id);
            Toast.success('Lançamento excluído com sucesso.');
            App.closeTxDetailModal();
            App.loadView(App.currentView);
        } catch (err) {
            console.error('Erro ao deletar lançamento:', err);
            Toast.error('Erro ao excluir: ' + err.message);
        }
    },

    globalFilters: (() => {
        const now = new Date();
        return {
            mes: String(now.getMonth() + 1).padStart(2, '0'),
            ano: String(now.getFullYear()),
            busca: ''
        };
    })(),

    getFilterHTML: () => {
        const anos = [2024, 2025, 2026, 2027, 2028];
        const meses = [
            {v: '01', l: 'Janeiro'}, {v: '02', l: 'Fevereiro'}, {v: '03', l: 'Março'},
            {v: '04', l: 'Abril'}, {v: '05', l: 'Maio'}, {v: '06', l: 'Junho'},
            {v: '07', l: 'Julho'}, {v: '08', l: 'Agosto'}, {v: '09', l: 'Setembro'},
            {v: '10', l: 'Outubro'}, {v: '11', l: 'Novembro'}, {v: '12', l: 'Dezembro'}
        ];
        
        return `
            <div class="card mb-4 filter-card">
                <div class="filter-grid">
                    <div class="form-group filter-item">
                        <label>Mês</label>
                        <select id="filter-mes" class="input-control">
                            <option value="">Todos os Meses</option>
                            ${meses.map(m => `<option value="${m.v}" ${App.globalFilters.mes === m.v ? 'selected' : ''}>${m.l}</option>`).join('')}
                        </select>
                    </div>
                    <div class="form-group filter-item">
                        <label>Ano</label>
                        <select id="filter-ano" class="input-control">
                            <option value="">Todos os Anos</option>
                            ${anos.map(a => `<option value="${a}" ${App.globalFilters.ano == a ? 'selected' : ''}>${a}</option>`).join('')}
                        </select>
                    </div>
                    <div class="form-group filter-item filter-search">
                        <label>Buscar</label>
                        <input type="text" id="filter-busca" class="input-control" placeholder="Palavra-chave..." value="${App.globalFilters.busca}">
                    </div>
                    <div class="form-group filter-actions">
                        <div class="filter-buttons-wrapper">
                            <button id="btn-apply-filter" class="btn btn-primary"><i class="ph ph-funnel"></i> Filtrar</button>
                            <button id="btn-clear-filter" class="btn btn-outline" title="Limpar Filtros"><i class="ph ph-eraser"></i> Limpar</button>
                        </div>
                    </div>
                </div>
            </div>
        `;
    },

    bindFilters: (callback) => {
        App.currentFilterCallback = callback;
        document.getElementById('btn-apply-filter')?.addEventListener('click', () => {
            App.globalFilters.mes = document.getElementById('filter-mes').value;
            App.globalFilters.ano = document.getElementById('filter-ano').value;
            App.globalFilters.busca = document.getElementById('filter-busca').value.toLowerCase().trim();
            callback();
        });
        
        document.getElementById('btn-clear-filter')?.addEventListener('click', () => {
            App.globalFilters.mes = '';
            App.globalFilters.ano = '';
            App.globalFilters.busca = '';
            document.getElementById('filter-mes').value = '';
            document.getElementById('filter-ano').value = '';
            document.getElementById('filter-busca').value = '';
            callback();
        });
    },

    openMobileFilterModal: () => {
        const modal = document.getElementById('modal-filter-mobile');
        if (!modal) return;
        const selMes = document.getElementById('mobile-filter-mes');
        const selAno = document.getElementById('mobile-filter-ano');
        const inBusca = document.getElementById('mobile-filter-busca');
        if (selMes) selMes.value = App.globalFilters.mes || '';
        if (selAno) selAno.value = App.globalFilters.ano || '';
        if (inBusca) inBusca.value = App.globalFilters.busca || '';
        modal.style.display = 'flex';
        setTimeout(() => {
            modal.classList.add('is-open');
        }, 10);
    },

    closeMobileFilterModal: () => {
        const modal = document.getElementById('modal-filter-mobile');
        if (!modal) return;
        modal.classList.remove('is-open');
        setTimeout(() => {
            modal.style.display = 'none';
        }, 250);
    },

    applyMobileFilterModal: () => {
        const selMes = document.getElementById('mobile-filter-mes');
        const selAno = document.getElementById('mobile-filter-ano');
        const inBusca = document.getElementById('mobile-filter-busca');
        App.globalFilters.mes = selMes ? selMes.value : '';
        App.globalFilters.ano = selAno ? selAno.value : '';
        App.globalFilters.busca = inBusca ? inBusca.value.toLowerCase().trim() : '';

        // Sincroniza campos desktop se existirem no DOM
        const dMes = document.getElementById('filter-mes');
        const dAno = document.getElementById('filter-ano');
        const dBusca = document.getElementById('filter-busca');
        if (dMes) dMes.value = App.globalFilters.mes;
        if (dAno) dAno.value = App.globalFilters.ano;
        if (dBusca) dBusca.value = App.globalFilters.busca;

        App.closeMobileFilterModal();
        if (typeof App.currentFilterCallback === 'function') {
            App.currentFilterCallback();
        } else {
            App.loadView(App.currentView);
        }
    },

    clearMobileFilters: () => {
        App.globalFilters.mes = '';
        App.globalFilters.ano = '';
        App.globalFilters.busca = '';

        const selMes = document.getElementById('mobile-filter-mes');
        const selAno = document.getElementById('mobile-filter-ano');
        const inBusca = document.getElementById('mobile-filter-busca');
        if (selMes) selMes.value = '';
        if (selAno) selAno.value = '';
        if (inBusca) inBusca.value = '';

        const dMes = document.getElementById('filter-mes');
        const dAno = document.getElementById('filter-ano');
        const dBusca = document.getElementById('filter-busca');
        if (dMes) dMes.value = '';
        if (dAno) dAno.value = '';
        if (dBusca) dBusca.value = '';

        App.closeMobileFilterModal();
        if (typeof App.currentFilterCallback === 'function') {
            App.currentFilterCallback();
        } else {
            App.loadView(App.currentView);
        }
    },
    
    applyFilters: (items, dateField = 'data', textFields = ['descricao', 'categoria']) => {
        return items.filter(item => {
            if (App.globalFilters.mes || App.globalFilters.ano) {
                const itemDate = item[dateField];
                if (!itemDate) return false;
                const [y, m, d] = itemDate.split('-');
                if (App.globalFilters.ano && y !== App.globalFilters.ano) return false;
                if (App.globalFilters.mes && m !== App.globalFilters.mes) return false;
            }
            
            if (App.globalFilters.busca) {
                const query = App.globalFilters.busca;
                const matchText = textFields.some(field => {
                    const val = item[field];
                    return val && String(val).toLowerCase().includes(query);
                });
                if (!matchText) return false;
            }
            
            return true;
        });
    }
};

// Namespace global das views
window.Views = {};

// Expõe App no objeto window para compatibilidade com outros scripts
window.App = App;
