// js/import-lancamentos.js — Importador/Exportador de Extratos (PDF, Excel, OFX, CSV, TXT) e Leitor de Nota Fiscal (OCR no cliente)

window.ImportadorLancamentos = {
    categoryRules: [
        {
            keywords: ['salario', 'salário', 'folha', 'pro-labore', 'prolabore', 'remuneracao', 'remuneração', 'rendimento', 'dividendo', 'juros sobre capital', 'reembolso', 'cashback'],
            category: 'Renda',
            typeHint: 'receita'
        },
        {
            keywords: ['ifood', 'ifd*', 'ifd ', 'i food', 'if00d', '1food', 'pag*ifood', 'mp *ifood', 'ifood.com', 'ifood club', 'rappi', 'ubereats', 'uber eats', 'supermercado', 'mercado', 'atacadao', 'atacadão', 'assai', 'assaí', 'carrefour', 'pao de acucar', 'extra', 'padaria', 'restaurante', 'lanchonete', 'burger', 'mcdonald', 'bk ', 'pizza', 'sushi', 'acougue', 'açougue', 'hortifruti', 'cafe', 'café', 'sorvete', 'confeitaria', 'almoco', 'almoço', 'jantar', 'marmita', 'delivery'],
            category: 'Alimentação'
        },
        {
            keywords: ['posto', 'combustivel', 'combustível', 'gasolina', 'etanol', 'diesel', 'shell', 'ipiranga', 'petrobras', 'br mania', 'ale ', 'oficina', 'mecanico', 'mecânico', 'auto pecas', 'autopeças', 'pneu', 'ipva', 'estacionamento', 'sem parar', 'veloe', 'conectcar', 'pedagio', 'pedágio', 'lava rapido', 'lava-rapido'],
            category: 'Carro',
            fallbackCategory: 'Transporte'
        },
        {
            keywords: ['uber', '99 ', '99app', 'cabify', 'indriver', 'passagem', 'onibus', 'ônibus', 'metro', 'metrô', 'bilhete unico', 'bilhete único', 'rodoviaria', 'azul ', 'gol ', 'latam', 'buser'],
            category: 'Transporte'
        },
        {
            keywords: ['aluguel', 'condominio', 'condomínio', 'energia', 'luz', 'enel', 'cpfl', 'cemig', 'copel', 'equatorial', 'celesc', 'energisa', 'agua', 'água', 'sabesp', 'sanepar', 'copasa', 'comgas', 'comgás', 'gas ', 'internet', 'vivo', 'claro', 'tim ', 'oi ', 'iptu', 'imobiliaria', 'imobiliária', 'moradia'],
            category: 'Moradia'
        },
        {
            keywords: ['farmacia', 'farmácia', 'drogaria', 'droga raia', 'drogasil', 'pague menos', 'panvel', 'ultrafarma', 'hospital', 'clinica', 'clínica', 'laboratorio', 'laboratório', 'medico', 'médico', 'dentista', 'consulta', 'exame', 'unimed', 'amil', 'sulamerica', 'bradesco saude', 'hapvida', 'academia', 'smartfit', 'smart fit', 'bluefit'],
            category: 'Saúde'
        },
        {
            keywords: ['netflix', 'spotify', 'amazon prime', 'prime video', 'disney', 'hbo', 'max ', 'youtube', 'globoplay', 'cinema', 'cinemark', 'ingresso', 'steam', 'playstation', 'xbox', 'nintendo', 'airbnb', 'hotel', 'pousada', 'bar ', 'pub ', 'choperia', 'cervejaria', 'teatro', 'show ', 'lazer'],
            category: 'Lazer'
        }
    ],

    _scriptPromises: {},

    loadExternalScript: (url, checkFn, errorMsg) => {
        if (checkFn()) return Promise.resolve();
        if (window.ImportadorLancamentos._scriptPromises[url]) {
            return window.ImportadorLancamentos._scriptPromises[url];
        }
        const promise = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = url;
            script.onload = () => {
                if (checkFn()) resolve();
                else reject(new Error(errorMsg || 'Biblioteca não inicializou corretamente.'));
            };
            script.onerror = () => {
                delete window.ImportadorLancamentos._scriptPromises[url];
                reject(new Error(errorMsg || 'Falha ao carregar biblioteca externa. Verifique sua conexão.'));
            };
            document.head.appendChild(script);
        });
        window.ImportadorLancamentos._scriptPromises[url] = promise;
        return promise;
    },

    normalizeText: (text) => {
        return String(text || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .trim();
    },

    resolveCategoryName: (preferred, fallback, availableCategories) => {
        const list = Array.isArray(availableCategories) && availableCategories.length > 0
            ? availableCategories
            : ['Alimentação', 'Moradia', 'Transporte', 'Lazer', 'Saúde', 'Renda', 'Carro', 'Outros'];

        const findInList = (target) => {
            if (!target) return null;
            const normTarget = window.ImportadorLancamentos.normalizeText(target);
            return list.find(c => window.ImportadorLancamentos.normalizeText(c) === normTarget)
                || list.find(c => window.ImportadorLancamentos.normalizeText(c).includes(normTarget))
                || null;
        };

        return findInList(preferred)
            || findInList(fallback)
            || findInList('Outros')
            || list[0];
    },

    suggestCategory: (descricao, tipo, availableCategories) => {
        const normDesc = window.ImportadorLancamentos.normalizeText(descricao);
        if (tipo === 'receita') {
            return window.ImportadorLancamentos.resolveCategoryName('Renda', 'Salário', availableCategories);
        }

        for (const rule of window.ImportadorLancamentos.categoryRules) {
            if (rule.typeHint && rule.typeHint !== tipo) continue;
            if (rule.keywords.some(kw => normDesc.includes(window.ImportadorLancamentos.normalizeText(kw)))) {
                return window.ImportadorLancamentos.resolveCategoryName(rule.category, rule.fallbackCategory, availableCategories);
            }
        }
        return window.ImportadorLancamentos.resolveCategoryName('Outros', null, availableCategories);
    },

    suggestForma: (descricao) => {
        const norm = window.ImportadorLancamentos.normalizeText(descricao);
        if (norm.includes('pix')) return 'Pix';
        if (norm.includes('credito') || norm.includes('fatura') || norm.includes('parcela')) return 'Cartão de Crédito';
        if (norm.includes('debito') || norm.includes('compra cartao')) return 'Cartão de Débito';
        if (norm.includes('dinheiro') || norm.includes('saque')) return 'Dinheiro';
        return 'Pix';
    },

    isBalanceOrSummaryText: (text) => {
        const norm = window.ImportadorLancamentos.normalizeText(text).replace(/\s+/g, ' ');
        if (!norm) return true;
        // Remove espaços entre letras caso PDF venha "S A L D O"
        const compact = norm.replace(/\b([a-z])\s+(?=[a-z]\b)/g, '$1');
        const balanceTerms = [
            'saldo do dia', 'saldo anterior', 'saldo final', 'saldo atual', 'saldo em conta',
            'saldo disponivel', 'saldo parcial', 'saldo credor', 'saldo devedor', 'saldo bloqueado',
            'saldo total', 'saldo projetado', 'saldo positivo', 'saldo negativo', 'saldo dia',
            'sdo do dia', 'sdo anterior', 'sdo atual', 'sdo final', 'sdo disp',
            'total de entradas', 'total de saidas', 'rendimento liquido',
            'ouvidoria', 'sac ', 'atendimento', 'cnpj', 'agencia', 'conta corrente', 'extrato de',
            'resumo do dia', 'valor do saldo'
        ];
        if (balanceTerms.some(t => norm.includes(t) || compact.includes(t))) return true;
        if (/^(?:saldo|sdo)\b/.test(norm)) return true;
        return false;
    },

    looksLikeExpense: (descricao) => {
        const norm = window.ImportadorLancamentos.normalizeText(descricao);
        const expenseHints = [
            'ifood', 'ifd*', 'ifd ', 'i food', 'rappi', 'uber', '99 ', '99app',
            'mercado', 'supermercado', 'padaria', 'restaurante', 'lanchonete', 'farmacia', 'drogaria',
            'posto', 'gasolina', 'combustivel', 'shell', 'ipiranga', 'petrobras',
            'compra', 'pagamento', 'pagto', 'pix enviado', 'enviado', 'debito', 'saque',
            'tarifa', 'iof', 'anuidade', 'fatura', 'transferencia realizada',
            'netflix', 'spotify', 'amazon', 'mercadolivre', 'mercado livre', 'shopee', 'shein', 'magalu',
            'aluguel', 'condominio', 'energia', 'enel', 'cpfl', 'agua', 'sabesp', 'internet', 'vivo', 'claro', 'tim '
        ];
        return expenseHints.some(h => norm.includes(h));
    },

    parseMoneyValue: (raw) => {
        if (typeof raw === 'number') return raw;
        let s = String(raw || '').trim().replace(/[R$\s]/g, '');
        if (!s) return NaN;

        const hasComma = s.includes(',');
        const hasDot = s.includes('.');
        if (hasComma && hasDot) {
            if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
                s = s.replace(/\./g, '').replace(',', '.');
            } else {
                s = s.replace(/,/g, '');
            }
        } else if (hasComma) {
            s = s.replace(',', '.');
        }
        s = s.replace(/[^0-9.-]/g, '');
        return parseFloat(s);
    },

    parseDateStr: (raw, defaultYear) => {
        const s = String(raw || '').trim();
        if (!s) return null;

        // YYYY-MM-DD
        let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (m) return `${m[1]}-${m[2]}-${m[3]}`;

        // DD/MM/YYYY ou DD-MM-YYYY
        m = s.match(/^(\d{2})[\/\-](\d{2})[\/\-](\d{4})/);
        if (m) return `${m[3]}-${m[2]}-${m[1]}`;

        // DD/MM/YY
        m = s.match(/^(\d{2})[\/\-](\d{2})[\/\-](\d{2})$/);
        if (m) return `20${m[3]}-${m[2]}-${m[1]}`;

        // DD/MM (usando ano inferido do extrato)
        m = s.match(/^(\d{2})[\/\-](\d{2})$/);
        if (m && defaultYear) {
            const mo = parseInt(m[2], 10);
            const dy = parseInt(m[1], 10);
            if (mo >= 1 && mo <= 12 && dy >= 1 && dy <= 31) {
                return `${defaultYear}-${m[2]}-${m[1]}`;
            }
        }

        // DD MMM YYYY ou DD de mês de YYYY (ex: 24 NOV 2026 / 24 de novembro de 2026)
        const mesesPt = {
            jan: '01', janeiro: '01',
            fev: '02', fevereiro: '02', feb: '02',
            mar: '03', marco: '03',
            abr: '04', abril: '04', apr: '04',
            mai: '05', maio: '05', may: '05',
            jun: '06', junho: '06',
            jul: '07', julho: '07',
            ago: '08', agosto: '08', aug: '08',
            set: '09', setembro: '09', sep: '09',
            out: '10', outubro: '10', oct: '10',
            nov: '11', novembro: '11',
            dez: '12', dezembro: '12', dec: '12'
        };
        const norm = window.ImportadorLancamentos.normalizeText(s);
        m = norm.match(/^(\d{1,2})\s+(?:de\s+)?([a-z]{3,10})(?:\s+(?:de\s+)?(\d{4}))?/);
        if (m && mesesPt[m[2]]) {
            const yr = m[3] || defaultYear || String(new Date().getFullYear());
            return `${yr}-${mesesPt[m[2]]}-${m[1].padStart(2, '0')}`;
        }

        // OFX YYYYMMDD...
        m = s.match(/^(\d{4})(\d{2})(\d{2})/);
        if (m) return `${m[1]}-${m[2]}-${m[3]}`;

        return null;
    },

    readFileTextSmart: (file) => {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
                const buffer = reader.result;
                let text = new TextDecoder('utf-8').decode(buffer);
                if (text.includes('\uFFFD')) {
                    text = new TextDecoder('windows-1252').decode(buffer);
                }
                resolve(text);
            };
            reader.onerror = () => reject(new Error('Não foi possível ler o arquivo.'));
            reader.readAsArrayBuffer(file);
        });
    },

    readFileArrayBuffer: (file) => {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(new Error('Não foi possível ler o arquivo.'));
            reader.readAsArrayBuffer(file);
        });
    },

    parseOFX: (content, availableCategories) => {
        const blocks = content.match(/<STMTTRN>[\s\S]*?(?:<\/STMTTRN>|(?=<STMTTRN>|<\/BANKTRANLIST>))/gi) || [];
        const transactions = [];

        const extractTag = (block, tag) => {
            const regex = new RegExp(`<${tag}>([^<\\r\\n]+)`, 'i');
            const match = block.match(regex);
            return match ? match[1].trim() : '';
        };

        for (const block of blocks) {
            const dtPosted = extractTag(block, 'DTPOSTED');
            const trnAmt = extractTag(block, 'TRNAMT');
            const memo = extractTag(block, 'MEMO');
            const name = extractTag(block, 'NAME');
            const trnType = extractTag(block, 'TRNTYPE').toUpperCase();

            const data = window.ImportadorLancamentos.parseDateStr(dtPosted);
            const rawVal = window.ImportadorLancamentos.parseMoneyValue(trnAmt);
            if (!data || isNaN(rawVal) || rawVal === 0) continue;

            const descricao = (memo || name || 'Movimentação Bancária').replace(/\s+/g, ' ').trim();
            if (window.ImportadorLancamentos.isBalanceOrSummaryText(descricao)) continue;
            const isReceita = rawVal > 0 || (trnType === 'CREDIT' && rawVal >= 0);
            const tipo = isReceita ? 'receita' : 'despesa';
            const valor = Math.abs(rawVal);

            transactions.push({
                data,
                descricao,
                valor,
                tipo,
                categoria: window.ImportadorLancamentos.suggestCategory(descricao, tipo, availableCategories),
                forma: window.ImportadorLancamentos.suggestForma(descricao)
            });
        }
        return transactions;
    },

    splitCSVLine: (line, delimiter) => {
        const result = [];
        let current = '';
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (ch === '"') {
                inQuotes = !inQuotes;
            } else if (ch === delimiter && !inQuotes) {
                result.push(current.trim());
                current = '';
            } else {
                current += ch;
            }
        }
        result.push(current.trim());
        return result.map(col => col.replace(/^"|"$/g, '').trim());
    },

    parseCSV: (content, availableCategories) => {
        const lines = content
            .replace(/\r\n/g, '\n')
            .replace(/\r/g, '\n')
            .split('\n')
            .map(l => l.trim())
            .filter(Boolean);

        if (lines.length < 2) return [];

        let headerIdx = 0;
        let delimiter = ';';
        for (let i = 0; i < Math.min(lines.length, 15); i++) {
            const line = lines[i];
            const semicolons = (line.match(/;/g) || []).length;
            const commas = (line.match(/,/g) || []).length;
            const tabs = (line.match(/\t/g) || []).length;
            const sep = semicolons >= commas && semicolons >= tabs ? ';' : (tabs > commas ? '\t' : ',');
            const cols = window.ImportadorLancamentos.splitCSVLine(line, sep);
            const joined = window.ImportadorLancamentos.normalizeText(cols.join(' '));
            if (cols.length >= 2 && (joined.includes('data') || joined.includes('date') || joined.includes('valor') || joined.includes('amount') || joined.includes('descri') || joined.includes('title') || joined.includes('historico'))) {
                headerIdx = i;
                delimiter = sep;
                break;
            }
        }

        const headers = window.ImportadorLancamentos.splitCSVLine(lines[headerIdx], delimiter)
            .map(h => window.ImportadorLancamentos.normalizeText(h));

        const findCol = (patterns) => headers.findIndex(h => patterns.some(p => h.includes(p)));

        let idxData = findCol(['data', 'date', 'dt', 'movimento', 'vencimento']);
        let idxDesc = findCol(['descri', 'historico', 'lancamento', 'title', 'estabelecimento', 'memo', 'detalhe', 'nome']);
        let idxVal = findCol(['valor', 'amount', 'value', 'quantia']);
        const idxCat = findCol(['categoria', 'category', 'grupo']);
        const idxCredito = findCol(['credito', 'entrada', 'receita']);
        const idxDebito = findCol(['debito', 'saida', 'despesa']);
        const idxTipo = findCol(['tipo', 'type', 'natureza']);

        if (idxData === -1) idxData = 0;
        if (idxDesc === -1) idxDesc = headers.length >= 3 ? 1 : 0;
        if (idxVal === -1 && idxCredito === -1 && idxDebito === -1) idxVal = headers.length - 1;

        const defaultYear = String(new Date().getFullYear());
        const transactions = [];
        for (let i = headerIdx + 1; i < lines.length; i++) {
            const cols = window.ImportadorLancamentos.splitCSVLine(lines[i], delimiter);
            if (cols.length < 2) continue;

            const data = window.ImportadorLancamentos.parseDateStr(cols[idxData], defaultYear);
            if (!data) continue;

            let rawVal = NaN;
            if (idxVal !== -1) {
                rawVal = window.ImportadorLancamentos.parseMoneyValue(cols[idxVal]);
            } else {
                const cred = idxCredito !== -1 ? window.ImportadorLancamentos.parseMoneyValue(cols[idxCredito]) : 0;
                const deb = idxDebito !== -1 ? window.ImportadorLancamentos.parseMoneyValue(cols[idxDebito]) : 0;
                if (!isNaN(cred) && cred > 0) rawVal = cred;
                else if (!isNaN(deb) && deb !== 0) rawVal = -Math.abs(deb);
            }
            if (isNaN(rawVal) || rawVal === 0) continue;

            const descricao = (cols[idxDesc] || 'Lançamento Importado').replace(/\s+/g, ' ').trim();
            if (window.ImportadorLancamentos.isBalanceOrSummaryText(descricao)) continue;

            let tipo = rawVal > 0 ? 'receita' : 'despesa';
            if (idxTipo !== -1 && cols[idxTipo]) {
                const t = window.ImportadorLancamentos.normalizeText(cols[idxTipo]);
                if (t.includes('receit') || t.includes('cred') || t.includes('entrad')) tipo = 'receita';
                else if (t.includes('desp') || t.includes('deb') || t.includes('said')) tipo = 'despesa';
            } else if (rawVal > 0 && idxCredito === -1 && window.ImportadorLancamentos.looksLikeExpense(descricao)) {
                // Faturas de cartão / extratos sem sinal '-' trazem compras com valor positivo
                tipo = 'despesa';
            }

            const valor = Math.abs(rawVal);
            const rawCat = (idxCat !== -1 && cols[idxCat]) ? cols[idxCat].trim() : '';
            const categoria = rawCat
                ? window.ImportadorLancamentos.resolveCategoryName(rawCat, null, availableCategories)
                : window.ImportadorLancamentos.suggestCategory(descricao, tipo, availableCategories);

            transactions.push({
                data,
                descricao,
                valor,
                tipo,
                categoria,
                forma: window.ImportadorLancamentos.suggestForma(descricao)
            });
        }
        return transactions;
    },

    parseBankTextLines: (lines, availableCategories) => {
        const joinedAll = lines.join(' ');
        const yearMatch = joinedAll.match(/\b(202[0-9])\b/);
        const defaultYear = yearMatch ? yearMatch[1] : String(new Date().getFullYear());

        const creditHints = ['pix recebido', 'recebido', 'deposito', 'salario', 'rendimento', 'resgate', 'estorno', 'ted recebida', 'doc recebido', 'entrada', 'credito em conta'];
        const debitHints = ['pix enviado', 'enviado', 'pagamento', 'compra', 'debito', 'saque', 'tarifa', 'iof', 'anuidade', 'fatura', 'transferencia realizada'];

        let currentSectionDate = null;
        const transactions = [];

        for (let i = 0; i < lines.length; i++) {
            const line = String(lines[i] || '').replace(/\s+/g, ' ').trim();
            if (!line || line.length < 4) continue;

            if (window.ImportadorLancamentos.isBalanceOrSummaryText(line)) continue;

            // Detecta cabeçalho de seção de data isolada (ex: "24 NOV 2026" ou "24/11/2026")
            const sectionOnlyDate = window.ImportadorLancamentos.parseDateStr(line, defaultYear);
            if (sectionOnlyDate && line.length <= 26 && !/\d+,\d{2}/.test(line)) {
                currentSectionDate = sectionOnlyDate;
                continue;
            }

            // Detecta data no início da linha
            let lineDate = null;
            let restLine = line;
            const datePrefixMatch = line.match(/^(\d{2}[\/\-]\d{2}(?:[\/\-]\d{2,4})?|\d{4}-\d{2}-\d{2}|\d{1,2}\s+(?:de\s+)?[a-zA-ZçÇ]{3,10}(?:\s+(?:de\s+)?\d{4})?)\s+(.+)$/i);
            if (datePrefixMatch) {
                const parsedPrefix = window.ImportadorLancamentos.parseDateStr(datePrefixMatch[1], defaultYear);
                if (parsedPrefix) {
                    lineDate = parsedPrefix;
                    restLine = datePrefixMatch[2];
                }
            }

            const effectiveDate = lineDate || currentSectionDate;
            if (!effectiveDate) continue;

            // Extrai valores monetários na linha (suporta sinal antes ou C/D depois)
            const valRegex = /([+\-]?\s*(?:R\$\s*)?\d{1,3}(?:\.\d{3})*,\d{2}|[+\-]?\s*(?:R\$\s*)?\d+,\d{2})\s*([CDcd])?/g;
            const matches = [...restLine.matchAll(valRegex)];
            if (matches.length === 0) continue;

            // Quando há 2 valores na mesma linha (Valor da transação + Saldo do dia), o primeiro é o valor da movimentação
            const chosenMatch = matches[0];
            const rawValStr = chosenMatch[1];
            const cdFlag = (chosenMatch[2] || '').toUpperCase();

            let numericVal = window.ImportadorLancamentos.parseMoneyValue(rawValStr);
            if (isNaN(numericVal) || numericVal === 0) continue;

            // Remove o valor e flags da descrição
            let desc = restLine
                .replace(chosenMatch[0], '')
                .replace(/\b(R\$|\d{1,3}(?:\.\d{3})*,\d{2})\b/g, '')
                .replace(/\s+/g, ' ')
                .trim();
            if (window.ImportadorLancamentos.isBalanceOrSummaryText(desc)) continue;
            if (!desc || desc.length < 2) desc = 'Movimentação Bancária';

            const normDesc = window.ImportadorLancamentos.normalizeText(desc);
            let tipo = numericVal < 0 ? 'despesa' : 'receita';
            if (cdFlag === 'D') tipo = 'despesa';
            else if (cdFlag === 'C') tipo = 'receita';
            else if (window.ImportadorLancamentos.looksLikeExpense(desc)) tipo = 'despesa';
            else if (!rawValStr.includes('-') && !rawValStr.includes('+')) {
                if (creditHints.some(h => normDesc.includes(h))) tipo = 'receita';
                else if (debitHints.some(h => normDesc.includes(h))) tipo = 'despesa';
                else tipo = 'despesa';
            }

            transactions.push({
                data: effectiveDate,
                descricao: desc,
                valor: Math.abs(numericVal),
                tipo,
                categoria: window.ImportadorLancamentos.suggestCategory(desc, tipo, availableCategories),
                forma: window.ImportadorLancamentos.suggestForma(desc)
            });
        }

        return transactions;
    },

    extractBalanceFromOFX: (content) => {
        const ledgerMatch = String(content || '').match(/<(?:LEDGERBAL|AVAILBAL)>[\s\S]*?<BALAMT>([^<\r\n]+)/i);
        if (ledgerMatch) {
            const val = window.ImportadorLancamentos.parseMoneyValue(ledgerMatch[1]);
            if (!isNaN(val)) return val;
        }
        return null;
    },

    extractBalanceFromLines: (lines) => {
        const balanceTerms = ['saldo atual', 'saldo final', 'saldo em conta', 'saldo disponivel', 'saldo total', 'saldo no final', 'saldo do periodo'];
        const valRegex = /([+\-]?\s*(?:R\$\s*)?\d{1,3}(?:\.\d{3})*,\d{2}|[+\-]?\s*(?:R\$\s*)?\d+,\d{2})\s*([CDcd])?/g;
        let lastFound = null;

        for (let i = 0; i < lines.length; i++) {
            const line = String(lines[i] || '').trim();
            const norm = window.ImportadorLancamentos.normalizeText(line);
            if (!balanceTerms.some(t => norm.includes(t))) continue;

            const matches = [...line.matchAll(valRegex)];
            if (matches.length > 0) {
                const m = matches[matches.length - 1];
                let v = window.ImportadorLancamentos.parseMoneyValue(m[1]);
                if (!isNaN(v)) {
                    if ((m[2] || '').toUpperCase() === 'D') v = -Math.abs(v);
                    lastFound = v;
                }
            } else if (i + 1 < lines.length) {
                const nextMatches = [...String(lines[i + 1] || '').matchAll(valRegex)];
                if (nextMatches.length > 0) {
                    const m = nextMatches[0];
                    let v = window.ImportadorLancamentos.parseMoneyValue(m[1]);
                    if (!isNaN(v)) {
                        if ((m[2] || '').toUpperCase() === 'D') v = -Math.abs(v);
                        lastFound = v;
                    }
                }
            }
        }
        return lastFound;
    },

    parsePDF: async (file, availableCategories) => {
        await window.ImportadorLancamentos.loadExternalScript(
            'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
            () => Boolean(window.pdfjsLib),
            'Falha ao carregar leitor de PDF.'
        );
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

        const buffer = await window.ImportadorLancamentos.readFileArrayBuffer(file);
        const pdf = await window.pdfjsLib.getDocument({ data: buffer }).promise;
        const allLines = [];

        for (let p = 1; p <= pdf.numPages; p++) {
            const page = await pdf.getPage(p);
            const content = await page.getTextContent();
            const rowsMap = new Map();

            for (const item of content.items) {
                const str = (item.str || '').trim();
                if (!str) continue;
                const y = Math.round(item.transform[5] / 4) * 4;
                const x = item.transform[4];
                if (!rowsMap.has(y)) rowsMap.set(y, []);
                rowsMap.get(y).push({ x, str });
            }

            const sortedYs = [...rowsMap.keys()].sort((a, b) => b - a);
            for (const y of sortedYs) {
                const rowItems = rowsMap.get(y).sort((a, b) => a.x - b.x);
                const lineText = rowItems.map(i => i.str).join(' ').replace(/\s+/g, ' ').trim();
                if (lineText) allLines.push(lineText);
            }
        }

        const transactions = window.ImportadorLancamentos.parseBankTextLines(allLines, availableCategories);
        const detectedBalance = window.ImportadorLancamentos.extractBalanceFromLines(allLines);
        transactions.detectedBalance = detectedBalance;
        return transactions;
    },

    parseExcel: async (file, availableCategories) => {
        await window.ImportadorLancamentos.loadExternalScript(
            'https://cdn.sheetjs.com/xlsx-0.20.2/package-mini/xlsx.full.min.js',
            () => Boolean(window.XLSX),
            'Falha ao carregar leitor de Excel.'
        );

        const buffer = await window.ImportadorLancamentos.readFileArrayBuffer(file);
        const workbook = window.XLSX.read(buffer, { type: 'array', cellDates: true });
        for (const sheetName of workbook.SheetNames) {
            const sheet = workbook.Sheets[sheetName];
            const csvText = window.XLSX.utils.sheet_to_csv(sheet, { FS: ';', dateNF: 'dd/mm/yyyy' });
            const parsed = window.ImportadorLancamentos.parseCSV(csvText, availableCategories);
            if (parsed.length > 0) {
                parsed.detectedBalance = window.ImportadorLancamentos.extractBalanceFromLines(csvText.split(/\r?\n/));
                return parsed;
            }
        }
        return [];
    },

    parseFileDetailed: async (file, availableCategories, existingLancamentos = []) => {
        const nameLower = (file.name || '').toLowerCase();
        let parsed = [];
        let detectedBalance = null;

        if (nameLower.endsWith('.pdf') || file.type === 'application/pdf') {
            parsed = await window.ImportadorLancamentos.parsePDF(file, availableCategories);
            detectedBalance = parsed.detectedBalance ?? null;
        } else if (nameLower.endsWith('.xlsx') || nameLower.endsWith('.xls')) {
            parsed = await window.ImportadorLancamentos.parseExcel(file, availableCategories);
            detectedBalance = parsed.detectedBalance ?? null;
        } else {
            const text = await window.ImportadorLancamentos.readFileTextSmart(file);
            const isOFX = nameLower.endsWith('.ofx') || nameLower.endsWith('.qfx') || text.includes('<OFX>') || text.includes('<STMTTRN>');
            if (isOFX) {
                parsed = window.ImportadorLancamentos.parseOFX(text, availableCategories);
                detectedBalance = window.ImportadorLancamentos.extractBalanceFromOFX(text);
            } else {
                parsed = window.ImportadorLancamentos.parseCSV(text, availableCategories);
                const textLines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
                if (parsed.length === 0) {
                    parsed = window.ImportadorLancamentos.parseBankTextLines(textLines, availableCategories);
                }
                detectedBalance = window.ImportadorLancamentos.extractBalanceFromLines(textLines);
            }
        }

        const transactions = parsed.map(tx => {
            const normDesc = window.ImportadorLancamentos.normalizeText(tx.descricao);
            const isDuplicate = existingLancamentos.some(ex => {
                if (ex.data !== tx.data) return false;
                const diff = Math.abs((parseFloat(ex.valor) || 0) - tx.valor);
                if (diff > 0.02) return false;
                const exDesc = window.ImportadorLancamentos.normalizeText(ex.descricao);
                return exDesc === normDesc || exDesc.includes(normDesc.slice(0, 10)) || normDesc.includes(exDesc.slice(0, 10));
            });
            return { ...tx, isDuplicate };
        });

        return { transactions, detectedBalance };
    },

    parseFile: async (file, availableCategories, existingLancamentos = []) => {
        const res = await window.ImportadorLancamentos.parseFileDetailed(file, availableCategories, existingLancamentos);
        const arr = res.transactions;
        arr.detectedBalance = res.detectedBalance;
        return arr;
    },

    // === EXPORTAÇÃO DE EXTRATO (PDF, EXCEL, CSV) ===
    exportToCSV: (items, filename = 'finapp-extrato.csv') => {
        const header = ['Data', 'Descrição', 'Categoria', 'Forma de Pagamento', 'Tipo', 'Valor (R$)'];
        const escapeCell = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
        const rows = items.map(l => [
            l.data ? new Date(l.data + 'T00:00:00').toLocaleDateString('pt-BR') : '',
            l.descricao || '',
            l.categoria || 'Geral',
            l.forma || '',
            l.tipo === 'receita' ? 'Receita' : 'Despesa',
            (parseFloat(l.valor) || 0).toFixed(2).replace('.', ',')
        ].map(escapeCell).join(';'));

        const csvContent = '\uFEFF' + [header.map(escapeCell).join(';'), ...rows].join('\r\n');
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
    },

    exportToExcel: async (items, filename = 'finapp-extrato.xlsx') => {
        await window.ImportadorLancamentos.loadExternalScript(
            'https://cdn.sheetjs.com/xlsx-0.20.2/package-mini/xlsx.full.min.js',
            () => Boolean(window.XLSX),
            'Falha ao carregar gerador de Excel.'
        );
        const rows = items.map(l => ({
            Data: l.data ? new Date(l.data + 'T00:00:00').toLocaleDateString('pt-BR') : '',
            Descrição: l.descricao || '',
            Categoria: l.categoria || 'Geral',
            Pagamento: l.forma || '',
            Tipo: l.tipo === 'receita' ? 'Receita' : 'Despesa',
            Valor: parseFloat(l.valor) || 0
        }));
        const ws = window.XLSX.utils.json_to_sheet(rows);
        const wb = window.XLSX.utils.book_new();
        window.XLSX.utils.book_append_sheet(wb, ws, 'Extrato');
        window.XLSX.writeFile(wb, filename);
    },

    exportToPDF: async (items, filterLabel = 'Todos os períodos', filename = 'finapp-extrato.pdf') => {
        await window.ImportadorLancamentos.loadExternalScript(
            'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
            () => Boolean(window.jspdf && window.jspdf.jsPDF),
            'Falha ao carregar gerador de PDF.'
        );
        await window.ImportadorLancamentos.loadExternalScript(
            'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js',
            () => Boolean(window.jspdf && window.jspdf.jsPDF && window.jspdf.jsPDF.API && window.jspdf.jsPDF.API.autoTable),
            'Falha ao carregar tabela do PDF.'
        );

        const { jsPDF } = window.jspdf;
        const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });

        let totalRec = 0;
        let totalDesp = 0;
        items.forEach(l => {
            if (l.categoria === 'Transferência Interna') return;
            const v = parseFloat(l.valor) || 0;
            if (l.tipo === 'receita') totalRec += v;
            else totalDesp += v;
        });
        const saldo = totalRec - totalDesp;
        const fmt = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

        doc.setFillColor(10, 147, 150);
        doc.rect(0, 0, doc.internal.pageSize.width, 72, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFontSize(18);
        doc.text('FinApp — Extrato Financeiro', 40, 34);
        doc.setFontSize(10);
        doc.text(`Período: ${filterLabel || 'Geral'}  •  Gerado em ${new Date().toLocaleDateString('pt-BR')}`, 40, 54);

        doc.setTextColor(40, 40, 40);
        doc.setFontSize(10.5);
        doc.text(`Receitas: ${fmt(totalRec)}    |    Despesas: ${fmt(totalDesp)}    |    Saldo: ${fmt(saldo)}`, 40, 96);

        const tableBody = items.map(l => [
            l.data ? new Date(l.data + 'T00:00:00').toLocaleDateString('pt-BR') : '-',
            l.descricao || '-',
            l.categoria || 'Geral',
            l.forma || '-',
            l.tipo === 'receita' ? 'Receita' : 'Despesa',
            fmt(parseFloat(l.valor) || 0)
        ]);

        doc.autoTable({
            startY: 112,
            head: [['Data', 'Descrição', 'Categoria', 'Pagamento', 'Tipo', 'Valor']],
            body: tableBody,
            styles: { fontSize: 8.5, cellPadding: 5 },
            headStyles: { fillColor: [10, 147, 150], textColor: 255 },
            alternateRowStyles: { fillColor: [245, 248, 248] },
            columnStyles: { 5: { halign: 'right' } }
        });

        doc.save(filename);
    },

    // === LEITOR DE NOTA FISCAL POR FOTO (OCR COM BINARIZAÇÃO ADAPTATIVA) ===
    loadTesseract: () => {
        return window.ImportadorLancamentos.loadExternalScript(
            'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js',
            () => Boolean(window.Tesseract),
            'Falha ao carregar leitor de nota fiscal (verifique sua conexão).'
        ).then(() => window.Tesseract);
    },

    // Pré-processamento em JS puro (funciona no iOS Safari, Android e Desktop sem depender de ctx.filter)
    preprocessReceiptImage: async (file) => {
        let bitmap = null;
        let fallbackUrl = '';
        try {
            if (typeof createImageBitmap === 'function') {
                bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
            }
        } catch (_) {
            bitmap = null;
        }

        const source = bitmap || await new Promise((resolve, reject) => {
            fallbackUrl = URL.createObjectURL(file);
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => {
                URL.revokeObjectURL(fallbackUrl);
                reject(new Error('Não foi possível abrir a imagem da nota.'));
            };
            img.src = fallbackUrl;
        });

        const srcW = source.width;
        const srcH = source.height;
        const maxDim = 1600;
        let w = srcW;
        let h = srcH;
        if (w > maxDim || h > maxDim) {
            const ratio = Math.min(maxDim / w, maxDim / h);
            w = Math.round(w * ratio);
            h = Math.round(h * ratio);
        }

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(source, 0, 0, w, h);

        if (bitmap && typeof bitmap.close === 'function') bitmap.close();
        if (fallbackUrl) URL.revokeObjectURL(fallbackUrl);

        // 1. Versão grayscale com estiramento de contraste (fallback suave)
        const imgData = ctx.getImageData(0, 0, w, h);
        const data = imgData.data;
        const totalPixels = w * h;
        const gray = new Uint8Array(totalPixels);

        for (let i = 0, p = 0; i < data.length; i += 4, p++) {
            gray[p] = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
        }

        // 2. Binarização Adaptativa via Integral Image (remove sombras de cupom térmico)
        const integral = new Int32Array(totalPixels);
        for (let y = 0; y < h; y++) {
            let rowSum = 0;
            const rowOffset = y * w;
            for (let x = 0; x < w; x++) {
                rowSum += gray[rowOffset + x];
                integral[rowOffset + x] = (y > 0 ? integral[rowOffset - w + x] : 0) + rowSum;
            }
        }

        const radius = Math.max(12, Math.round(Math.min(w, h) / 48));
        const thresholdFactor = 0.87;

        for (let y = 0; y < h; y++) {
            const y1 = Math.max(0, y - radius);
            const y2 = Math.min(h - 1, y + radius);
            for (let x = 0; x < w; x++) {
                const x1 = Math.max(0, x - radius);
                const x2 = Math.min(w - 1, x + radius);
                const count = (x2 - x1 + 1) * (y2 - y1 + 1);

                const a = (y1 > 0 && x1 > 0) ? integral[(y1 - 1) * w + (x1 - 1)] : 0;
                const b = (y1 > 0) ? integral[(y1 - 1) * w + x2] : 0;
                const c = (x1 > 0) ? integral[y2 * w + (x1 - 1)] : 0;
                const d = integral[y2 * w + x2];
                const mean = (d - b - c + a) / count;

                const idx = y * w + x;
                const bin = gray[idx] < mean * thresholdFactor ? 0 : 255;
                const p4 = idx * 4;
                data[p4] = bin;
                data[p4 + 1] = bin;
                data[p4 + 2] = bin;
                data[p4 + 3] = 255;
            }
        }

        ctx.putImageData(imgData, 0, 0);

        return {
            ocrDataUrl: canvas.toDataURL('image/png'),
            previewUrl: URL.createObjectURL(file)
        };
    },

    cleanOcrMoneyArtifacts: (text) => {
        return String(text || '')
            // Remove espaços em torno da vírgula em preços: "45 , 90" -> "45,90"
            .replace(/(\d)\s*,\s*(\d{2})\b/g, '$1,$2')
            // Normaliza R$ mal lido: "RS 45,90" / "R5 45,90"
            .replace(/\bR[S5$]\s*/gi, 'R$ ')
            // Corrige letras trocadas por dígitos na casa decimal
            .replace(/(\d+)[.,]([0-9OIlSs]{2})\b/g, (_, intPart, decPart) => {
                const fixedDec = decPart
                    .replace(/[Oo]/g, '0')
                    .replace(/[Il]/g, '1')
                    .replace(/[Ss]/g, '5');
                return `${intPart},${fixedDec}`;
            });
    },

    extractReceiptData: (ocrText, availableCategories) => {
        const cleanedText = window.ImportadorLancamentos.cleanOcrMoneyArtifacts(ocrText);
        const lines = cleanedText
            .split('\n')
            .map(l => l.trim())
            .filter(l => l.length > 0);

        // 1. Extrair Data
        let data = new Date().toISOString().split('T')[0];
        for (const line of lines) {
            const m = line.match(/(\d{2})[\/\-](\d{2})[\/\-](\d{2,4})/);
            if (m) {
                const year = m[3].length === 2 ? `20${m[3]}` : m[3];
                const month = m[2];
                const day = m[1];
                if (parseInt(month, 10) >= 1 && parseInt(month, 10) <= 12 && parseInt(day, 10) >= 1 && parseInt(day, 10) <= 31) {
                    data = `${year}-${month}-${day}`;
                    break;
                }
            }
        }

        // 2. Extrair Valor Total com prioridade rigorosa
        let valor = '';
        const priorityGroups = [
            ['valor a pagar', 'total a pagar', 'valor pago', 'total pago', 'total liquido', 'valor liquido'],
            ['valor total', 'total geral', 'total da nota', 'total r$', 'vlr total', 'tot a pagar', 'tot geral'],
            ['total', 'subtotal']
        ];
        const excludeTerms = ['tribut', 'impost', 'icms', 'base', 'desconto', 'qtd', 'itens', 'troco', 'unidade'];
        const moneyRegex = /(?:r\$\s*)?(\d{1,4}(?:\.\d{3})*,\d{2}|\d+[.,]\d{2})/gi;

        for (const group of priorityGroups) {
            if (valor) break;
            for (let i = 0; i < lines.length; i++) {
                const line = lines[i];
                const normLine = window.ImportadorLancamentos.normalizeText(line);
                if (excludeTerms.some(ex => normLine.includes(ex))) continue;
                if (!group.some(kw => normLine.includes(kw))) continue;

                const matchesOnLine = [...line.matchAll(moneyRegex)];
                if (matchesOnLine.length > 0) {
                    const lastMatch = matchesOnLine[matchesOnLine.length - 1][1];
                    const parsed = window.ImportadorLancamentos.parseMoneyValue(lastMatch);
                    if (!isNaN(parsed) && parsed > 0 && parsed < 200000) {
                        valor = parsed.toFixed(2);
                        break;
                    }
                }
                if (!valor && i + 1 < lines.length) {
                    const nextLine = lines[i + 1];
                    const nextMatches = [...nextLine.matchAll(moneyRegex)];
                    if (nextMatches.length > 0) {
                        const parsed = window.ImportadorLancamentos.parseMoneyValue(nextMatches[nextMatches.length - 1][1]);
                        if (!isNaN(parsed) && parsed > 0 && parsed < 200000) {
                            valor = parsed.toFixed(2);
                            break;
                        }
                    }
                }
            }
        }

        // Estratégia B: Linha de pagamento (Cartão / Dinheiro / Pix)
        if (!valor) {
            const payKeywords = ['cartao', 'debito', 'credito', 'dinheiro', 'pix', 'visa', 'master', 'elo', 'pagamento'];
            for (const line of lines) {
                const normLine = window.ImportadorLancamentos.normalizeText(line);
                if (excludeTerms.some(ex => normLine.includes(ex))) continue;
                if (payKeywords.some(kw => normLine.includes(kw))) {
                    const matches = [...line.matchAll(moneyRegex)];
                    if (matches.length > 0) {
                        const parsed = window.ImportadorLancamentos.parseMoneyValue(matches[matches.length - 1][1]);
                        if (!isNaN(parsed) && parsed > 0 && parsed < 200000) {
                            valor = parsed.toFixed(2);
                            break;
                        }
                    }
                }
            }
        }

        // Estratégia C: Fallback ignorando linhas fiscais/códigos
        if (!valor) {
            const candidateValues = [];
            for (const line of lines) {
                const norm = window.ImportadorLancamentos.normalizeText(line);
                if (norm.includes('cnpj') || norm.includes('cpf') || norm.includes('tribut') || norm.includes('chave') || norm.includes('serie') || norm.includes('troco')) {
                    continue;
                }
                const matches = [...line.matchAll(moneyRegex)];
                for (const m of matches) {
                    const parsed = window.ImportadorLancamentos.parseMoneyValue(m[1]);
                    if (!isNaN(parsed) && parsed >= 0.50 && parsed < 50000) {
                        candidateValues.push(parsed);
                    }
                }
            }
            if (candidateValues.length > 0) {
                valor = Math.max(...candidateValues).toFixed(2);
            }
        }

        // 3. Extrair Nome do Estabelecimento
        const ignoreWords = ['cupom', 'fiscal', 'danfe', 'nfce', 'nfc-e', 'documento auxiliar', 'cnpj', 'ie:', 'extrato', 'comprovante', 'sat', 'via cliente', 'consumidor'];
        let descricao = 'Compra em Nota Fiscal';
        for (const line of lines.slice(0, 12)) {
            const norm = window.ImportadorLancamentos.normalizeText(line);
            const hasLetters = /[a-z]{3,}/.test(norm);
            const isIgnored = ignoreWords.some(w => norm.includes(w));
            if (hasLetters && !isIgnored && line.length >= 3 && line.length <= 60) {
                descricao = line.replace(/[^a-zA-Z0-9À-ÿ\s&.\-]/g, '').trim();
                if (descricao.length >= 3) break;
            }
        }

        const categoria = window.ImportadorLancamentos.suggestCategory(`${descricao} ${cleanedText}`, 'despesa', availableCategories);
        const forma = window.ImportadorLancamentos.suggestForma(cleanedText);

        return {
            data,
            descricao,
            valor,
            tipo: 'despesa',
            categoria,
            forma,
            rawText: cleanedText
        };
    },

    scanReceiptImage: async (file, availableCategories, onProgress) => {
        try {
            const [{ ocrDataUrl, previewUrl }, Tesseract] = await Promise.all([
                window.ImportadorLancamentos.preprocessReceiptImage(file),
                window.ImportadorLancamentos.loadTesseract()
            ]);

            let rawText = '';
            try {
                const worker = await Tesseract.createWorker('por', 1, {
                    logger: (m) => {
                        if (m.status === 'recognizing text' && typeof onProgress === 'function') {
                            onProgress(Math.round((m.progress || 0) * 100));
                        }
                    }
                });
                await worker.setParameters({ tessedit_pageseg_mode: '6' });
                const res = await worker.recognize(ocrDataUrl);
                rawText = res?.data?.text || '';
                await worker.terminate();
            } catch (workerErr) {
                console.warn('[OCR worker fallback]', workerErr);
                const res = await Tesseract.recognize(ocrDataUrl, 'por');
                rawText = res?.data?.text || '';
            }

            const extracted = window.ImportadorLancamentos.extractReceiptData(rawText, availableCategories);
            return { ...extracted, previewUrl };
        } catch (err) {
            console.error('[OCR Error]', err);
            let previewUrl = '';
            try { previewUrl = URL.createObjectURL(file); } catch (_) {}
            return {
                data: new Date().toISOString().split('T')[0],
                descricao: 'Compra em Nota Fiscal',
                valor: '',
                tipo: 'despesa',
                categoria: availableCategories[0] || 'Alimentação',
                forma: 'Pix',
                previewUrl,
                rawText: '',
                ocrWarning: 'Não conseguimos ler todos os dados automaticamente da foto. Confira e complete os campos abaixo:'
            };
        }
    }
};
