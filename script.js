/* =========================================================
   ACERTEI ENEM
   Fonte das questões: API ENEM
========================================================= */

"use strict";

const API_BASE = "https://api.enem.dev/v1";
const TAMANHO_PAGINA = 50;

let todasQuestoes = [];
let questoesSimulado = [];
let indiceAtual = 0;
let acertos = 0;
let erros = 0;
let respostaSelecionada = null;
let respostasUsuario = [];

const telaConfiguracao = document.getElementById("tela-configuracao");
const telaSimulado = document.getElementById("tela-simulado");
const telaResultado = document.getElementById("tela-resultado");
const telaRevisao = document.getElementById("tela-revisao");

const btnIniciar = document.getElementById("btn-iniciar");
const btnResponder = document.getElementById("btn-responder");
const btnProxima = document.getElementById("btn-proxima");
const btnNovo = document.getElementById("btn-novo");
const btnRevisar = document.getElementById("btn-revisar");
const btnVoltar = document.getElementById("btn-voltar");
const btnVoltarSimulado = document.getElementById("btn-voltar-simulador");
const selectAno = document.getElementById("ano");
const selectDisciplina = document.getElementById("disciplina");

const disciplinasCache = new Map();
const anosCache = new Map();

if (selectAno) {
    selectAno.addEventListener("change", () => {
        atualizarDisciplinas(selectAno.value).catch(console.error);
    });
}

if (selectAno) {
    setTimeout(() => carregarAnosDisponiveis().catch(() => {}), 50);
}

if (btnIniciar) btnIniciar.addEventListener("click", iniciarSimulado);
if (btnResponder) btnResponder.addEventListener("click", verificarResposta);
if (btnProxima) btnProxima.addEventListener("click", proximaQuestao);
if (btnRevisar) btnRevisar.addEventListener("click", mostrarRevisao);
if (btnVoltar) btnVoltar.addEventListener("click", voltarResultado);
if (btnNovo) btnNovo.addEventListener("click", novoSimulado);
if (btnVoltarSimulado) btnVoltarSimulado.addEventListener("click", voltarAoInicio);

function normalizeString(value) {
    if (!value) return "";
    return String(value)
        .toLowerCase()
        .normalize("NFD")
        .replace(/\p{Diacritic}/gu, "")
        .replace(/[^a-z0-9]+/g, "-");
}

function obterNomeDisciplina(codigo) {
    const nomes = {
        matematica: "Matemática e suas Tecnologias",
        "ciencias-natureza": "Ciências da Natureza e suas Tecnologias",
        "ciencias-humanas": "Ciências Humanas e suas Tecnologias",
        linguagens: "Linguagens, Códigos e suas Tecnologias"
    };

    if (!codigo) return "Área não identificada";
    const chave = normalizeString(codigo);
    if (nomes[chave]) return nomes[chave];
    return String(codigo);
}

function escapeAttribute(valor) {
    return String(valor)
        .replace(/&/g, "&amp;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

function formatarTexto(texto) {
    if (!texto) return "";

    const imagens = [];
    let processado = String(texto);

    processado = processado.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_match, alt, url) => {
        const urlLimpa = String(url).trim().replace(/^<|>$/g, "");
        const indice = imagens.length;
        imagens.push(`<img class="questao-imagem" src="${escapeAttribute(urlLimpa)}" alt="${escapeAttribute(alt || "Imagem da questão")}" loading="lazy" decoding="async">`);
        return `__IMG_PLACEHOLDER_${indice}__`;
    });

    processado = processado.replace(/<img[^>]+src=["']([^"']+)["'][^>]*>/gi, (_match, src) => {
        const indice = imagens.length;
        imagens.push(`<img class="questao-imagem" src="${escapeAttribute(src)}" alt="Imagem da questão" loading="lazy" decoding="async">`);
        return `__IMG_PLACEHOLDER_${indice}__`;
    });

    let seguro = processado
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");

    seguro = seguro.replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>");
    seguro = seguro.replace(/\r?\n/g, "<br>");
    seguro = seguro.replace(/__IMG_PLACEHOLDER_(\d+)__/g, (_match, indice) => imagens[Number(indice)] || "");
    return seguro;
}

async function buscarTodasQuestoes(ano) {
    let todas = [];
    let offset = 0;
    let continuar = true;
    const limite = 500;

    while (continuar && todas.length < limite) {
        const url = `${API_BASE}/exams/${encodeURIComponent(ano)}/questions?limit=${TAMANHO_PAGINA}&offset=${offset}`;
        const resposta = await fetch(url, { method: "GET", headers: { Accept: "application/json" } });

        if (!resposta.ok) {
            let detalhe = "";
            try {
                const erroApi = await resposta.json();
                detalhe = erroApi?.error?.message ? ` — ${erroApi.error.message}` : "";
            } catch (_) {}
            throw new Error(`Erro HTTP ${resposta.status}${detalhe}`);
        }

        const dados = await resposta.json();
        if (!Array.isArray(dados.questions)) {
            throw new Error("Formato inesperado da API: o campo 'questions' não é uma lista.");
        }

        todas = todas.concat(dados.questions);
        const metadata = dados.metadata || {};
        continuar = metadata.hasMore === true || (metadata.hasMore === undefined && dados.questions.length === TAMANHO_PAGINA);
        offset += TAMANHO_PAGINA;

        if (dados.questions.length < TAMANHO_PAGINA) continuar = false;
    }

    const mapa = new Map();
    todas.forEach((q) => {
        const chave = `${q.year || ""}-${q.index || ""}-${q.discipline || ""}`;
        if (q && chave) mapa.set(chave, q);
    });

    return [...mapa.values()];
}

async function buscarAnosDisponiveis() {
    const url = `${API_BASE}/exams`;
    const resposta = await fetch(url, { method: "GET", headers: { Accept: "application/json" } });

    if (!resposta.ok) {
        throw new Error("Não foi possível consultar os anos disponíveis na API do ENEM.");
    }

    const dados = await resposta.json();
    const anos = Array.isArray(dados?.years) ? dados.years : [];

    return anos
        .map((ano) => Number(ano))
        .filter((ano) => Number.isInteger(ano) && ano > 0)
        .sort((a, b) => b - a);
}

async function carregarAnosDisponiveis() {
    if (!selectAno) return;

    try {
        const anos = await buscarAnosDisponiveis();
        if (!anos.length) return;

        anosCache.set("anos", anos);
        const atual = selectAno.value;
        selectAno.innerHTML = "";

        anos.forEach((ano) => {
            const option = document.createElement("option");
            option.value = String(ano);
            option.textContent = `ENEM ${ano}`;
            selectAno.appendChild(option);
        });

        if (atual) {
            const existe = Array.from(selectAno.options).some((option) => option.value === String(atual));
            if (existe) selectAno.value = String(atual);
            else selectAno.value = String(anos[0]);
        } else {
            selectAno.value = String(anos[0]);
        }

        await atualizarDisciplinas(selectAno.value);
    } catch (erro) {
        console.error("Erro ao carregar anos disponíveis:", erro);
    }
}

async function buscarDisciplinasDoAno(ano) {
    if (disciplinasCache.has(ano)) return disciplinasCache.get(ano);

    const disciplinas = new Set();
    let offset = 0;
    let continuar = true;

    while (continuar && disciplinas.size < 20) {
        const url = `${API_BASE}/exams/${encodeURIComponent(ano)}/questions?limit=${TAMANHO_PAGINA}&offset=${offset}`;
        const resposta = await fetch(url, { method: "GET", headers: { Accept: "application/json" } });
        if (!resposta.ok) break;

        const dados = await resposta.json();
        if (!Array.isArray(dados.questions)) break;

        dados.questions.forEach((q) => {
            if (q?.discipline) disciplinas.add(q.discipline);
        });

        const metadata = dados.metadata || {};
        continuar = metadata.hasMore === true || (metadata.hasMore === undefined && dados.questions.length === TAMANHO_PAGINA);
        offset += TAMANHO_PAGINA;
        if (dados.questions.length < TAMANHO_PAGINA) continuar = false;
    }

    const resultado = Array.from(disciplinas);
    disciplinasCache.set(ano, resultado);
    return resultado;
}

async function atualizarDisciplinas(ano) {
    if (!selectDisciplina) return;

    try {
        mostrarLoading(true);
        const lista = await buscarDisciplinasDoAno(ano);

        if (!Array.isArray(lista) || lista.length === 0) {
            mostrarLoading(false);
            return;
        }

        const atual = selectDisciplina.value;
        selectDisciplina.innerHTML = "";

        lista.forEach((code) => {
            const opt = document.createElement("option");
            opt.value = code;
            opt.textContent = obterNomeDisciplina(code);
            selectDisciplina.appendChild(opt);
        });

        if (atual) {
            const norm = (s) => String(s || "").toLowerCase();
            const found = Array.from(selectDisciplina.options).find((o) => norm(o.value) === norm(atual) || norm(o.text) === norm(atual) || norm(o.text).includes(norm(atual)));
            if (found) selectDisciplina.value = found.value;
        }
    } catch (e) {
        console.error("Erro ao atualizar disciplinas:", e);
    } finally {
        mostrarLoading(false);
    }
}

function mostrarLoading(mostrar) {
    const loading = document.getElementById("loading-config");
    if (!loading) return;
    loading.classList.toggle("escondido", !mostrar);
}

function limparErro() {
    const elemento = document.getElementById("erro-config");
    if (!elemento) return;
    elemento.textContent = "";
    elemento.classList.add("escondido");
}

function mostrarErro(mensagem) {
    const elemento = document.getElementById("erro-config");
    if (!elemento) {
        alert(mensagem);
        return;
    }
    elemento.textContent = mensagem;
    elemento.classList.remove("escondido");
}

function embaralharArray(array) {
    const copia = [...array];
    for (let i = copia.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copia[i], copia[j]] = [copia[j], copia[i]];
    }
    return copia;
}

function filtrarQuestoesPorDisciplina(questoes, disciplinaSelecionada) {
    if (!Array.isArray(questoes) || questoes.length === 0) return [];

    const alvo = normalizeString(disciplinaSelecionada);
    const nomes = new Set([alvo, normalizeString(obterNomeDisciplina(disciplinaSelecionada))]);

    const corresponde = (questao) => {
        if (!questao) return false;
        const valores = [
            questao.discipline,
            questao.subject,
            questao.area,
            questao.section,
            questao.category,
            questao.disciplineName,
            obterNomeDisciplina(questao.discipline),
            obterNomeDisciplina(questao.subject),
            obterNomeDisciplina(questao.area),
            obterNomeDisciplina(questao.section),
            obterNomeDisciplina(questao.category)
        ].filter(Boolean);

        return valores.some((valor) => {
            const n = normalizeString(valor);
            if (!n) return false;
            return [...nomes].some((alias) => alias && (n === alias || n.includes(alias) || alias.includes(n)));
        });
    };

    const filtradas = questoes.filter(corresponde);
    if (filtradas.length > 0) return filtradas;

    return questoes.filter((q) => {
        const valor = normalizeString(obterNomeDisciplina(q?.discipline));
        return valor === alvo || valor.includes(alvo) || alvo.includes(valor);
    });
}

async function iniciarSimulado() {
    const ano = document.getElementById("ano")?.value;
    const disciplina = document.getElementById("disciplina")?.value;
    const quantidade = Number(document.getElementById("quantidade")?.value || 0);
    const embaralhar = document.getElementById("embaralhar")?.checked;

    limparErro();
    mostrarLoading(true);
    btnIniciar.disabled = true;

    try {
        if (!ano || !disciplina || !quantidade) {
            throw new Error("Selecione ano, área e quantidade de questões.");
        }

        todasQuestoes = await buscarTodasQuestoes(ano);
        if (!Array.isArray(todasQuestoes) || todasQuestoes.length === 0) {
            throw new Error("A API não retornou questões para este ano.");
        }

        let filtradas = filtrarQuestoesPorDisciplina(todasQuestoes, disciplina);
        filtradas = filtradas.filter((q) => Array.isArray(q?.alternatives) && q.alternatives.length > 0 && q.correctAlternative);

        if (filtradas.length === 0) {
            filtradas = todasQuestoes.filter((q) => Array.isArray(q?.alternatives) && q.alternatives.length > 0 && q.correctAlternative);
        }

        if (embaralhar) filtradas = embaralharArray(filtradas);

        questoesSimulado = filtradas.slice(0, Math.min(quantidade, filtradas.length));
        if (questoesSimulado.length === 0) {
            throw new Error("Não foi possível encontrar questões válidas para a área escolhida.");
        }

        indiceAtual = 0;
        acertos = 0;
        erros = 0;
        respostaSelecionada = null;
        respostasUsuario = [];

        telaConfiguracao.classList.add("escondido");
        telaResultado.classList.add("escondido");
        telaRevisao.classList.add("escondido");
        telaSimulado.classList.remove("escondido");

        mostrarQuestao();
    } catch (erro) {
        console.error("ERRO COMPLETO:", erro);
        mostrarErro(erro.message || "Não foi possível carregar as questões.");
    } finally {
        mostrarLoading(false);
        btnIniciar.disabled = false;
    }
}

function mostrarQuestao() {
    const questao = questoesSimulado[indiceAtual];
    if (!questao) {
        finalizarSimulado();
        return;
    }

    respostaSelecionada = null;

    document.getElementById("informacao-questao").textContent = `Questão ${indiceAtual + 1} de ${questoesSimulado.length}`;
    document.getElementById("contador-acertos").textContent = `Acertos: ${acertos}`;
    document.getElementById("barra-progresso").style.width = `${((indiceAtual + 1) / questoesSimulado.length) * 100}%`;
    document.getElementById("ano-questao").textContent = `ENEM ${questao.year}`;
    document.getElementById("disciplina-questao").textContent = obterNomeDisciplina(questao.discipline);
    document.getElementById("titulo-questao").textContent = `Questão ${questao.index}`;
    document.getElementById("contexto-questao").innerHTML = formatarTexto(questao.context || "");
    document.getElementById("introducao-alternativas").textContent = questao.alternativesIntroduction || "";

    mostrarArquivos(questao);
    mostrarAlternativas(questao);

    const feedback = document.getElementById("feedback");
    feedback.className = "feedback";
    feedback.innerHTML = "";

    btnResponder.classList.remove("escondido");
    btnProxima.classList.add("escondido");
    atualizarPercentual();
}

function atualizarPercentual() {
    const totalRespondidas = respostasUsuario.length;
    const valor = totalRespondidas > 0 ? Math.round((acertos / totalRespondidas) * 100) : 0;
    const el = document.getElementById("percentual-simulador");
    if (el) el.textContent = `${valor}%`;
}

function mostrarAlternativas(questao) {
    const container = document.getElementById("alternativas");
    container.innerHTML = "";

    if (!Array.isArray(questao?.alternatives) || questao.alternatives.length === 0) {
        container.innerHTML = "<p>Esta questão não possui alternativas disponíveis.</p>";
        return;
    }

    questao.alternatives.forEach((alternativa) => {
        const elemento = document.createElement("div");
        elemento.className = "alternativa";
        elemento.dataset.letra = alternativa.letter;

        const letra = document.createElement("span");
        letra.className = "letra";
        letra.textContent = alternativa.letter;

        const texto = document.createElement("span");
        texto.innerHTML = formatarTexto(alternativa.text || "");

        elemento.appendChild(letra);
        elemento.appendChild(texto);
        elemento.addEventListener("click", () => selecionarAlternativa(elemento, alternativa.letter));
        container.appendChild(elemento);
    });
}

function selecionarAlternativa(elemento, letra) {
    if (!btnProxima.classList.contains("escondido")) return;

    document.querySelectorAll(".alternativa").forEach((item) => item.classList.remove("selecionada"));
    elemento.classList.add("selecionada");
    respostaSelecionada = letra;
}

function verificarResposta() {
    if (!respostaSelecionada) {
        alert("Escolha uma alternativa antes de responder.");
        return;
    }

    const questao = questoesSimulado[indiceAtual];
    const correta = questao.correctAlternative;

    document.querySelectorAll(".alternativa").forEach((alternativa) => {
        alternativa.style.pointerEvents = "none";
    });

    const elementoSelecionado = document.querySelector(`.alternativa[data-letra="${CSS.escape(respostaSelecionada)}"]`);
    const elementoCorreto = document.querySelector(`.alternativa[data-letra="${CSS.escape(correta)}"]`);
    const acertou = respostaSelecionada === correta;

    if (acertou) {
        acertos++;
        if (elementoSelecionado) elementoSelecionado.classList.add("correta");
        mostrarFeedback(true, "✅ Parabéns! Você acertou!");
    } else {
        erros++;
        if (elementoSelecionado) elementoSelecionado.classList.add("errada");
        if (elementoCorreto) elementoCorreto.classList.add("correta");
        mostrarFeedback(false, `❌ Você errou. A resposta correta é ${correta}.`);
    }

    respostasUsuario.push({ questao, resposta: respostaSelecionada, correta, acertou });
    document.getElementById("contador-acertos").textContent = `Acertos: ${acertos}`;
    atualizarPercentual();
    btnResponder.classList.add("escondido");
    btnProxima.classList.remove("escondido");
}

function mostrarFeedback(acertou, mensagem) {
    const feedback = document.getElementById("feedback");
    feedback.innerHTML = mensagem;
    feedback.className = acertou ? "feedback certo" : "feedback errado";
}

function encontrarTextoAlternativa(questao, letra) {
    if (!questao?.alternatives) return "";
    const alternativa = questao.alternatives.find((item) => item?.letter === letra);
    return alternativa?.text ? String(alternativa.text) : "";
}

function gerarExplicacaoQuestao(questao, respostaUsuario) {
    const textoAlternativaCorreta = encontrarTextoAlternativa(questao, questao?.correctAlternative);
    const disciplina = obterNomeDisciplina(questao?.discipline);

    const explicacaoBase =
        questao?.answerExplanation ||
        questao?.explanation ||
        questao?.resolution ||
        questao?.solution ||
        questao?.feedback ||
        "A alternativa correta é a que melhor responde ao enunciado, considerando o conceito principal da questão.";

    const conceitoBase =
        questao?.concept ||
        questao?.topic ||
        questao?.theme ||
        `${disciplina} — revise o conteúdo central desta temática para consolidar o aprendizado.`;

    const explicacao = `${explicacaoBase}`;
    const conceito = `Conceito-chave: ${conceitoBase}`;

    const respostaCerta = questao?.correctAlternative
        ? `A alternativa correta é a letra ${questao.correctAlternative}${textoAlternativaCorreta ? ` (${textoAlternativaCorreta})` : ""}.`
        : "A alternativa correta é a que melhor atende ao enunciado.";

    const mensagemUsuario = respostaUsuario
        ? `Sua resposta foi ${respostaUsuario}.`
        : "Você não marcou uma alternativa.";

    return {
        explicacao: `${respostaCerta} ${mensagemUsuario} ${explicacao}`,
        conceito
    };
}

function proximaQuestao() {
    indiceAtual++;
    if (indiceAtual < questoesSimulado.length) {
        mostrarQuestao();
    } else {
        finalizarSimulado();
    }
}

function finalizarSimulado() {
    const total = questoesSimulado.length;
    if (total === 0) return;

    const percentual = Math.round((acertos / total) * 100);
    document.getElementById("percentual").textContent = `${percentual}%`;
    document.getElementById("total-acertos").textContent = acertos;
    document.getElementById("total-erros").textContent = erros;
    document.getElementById("total-questoes").textContent = total;

    telaSimulado.classList.add("escondido");
    telaResultado.classList.remove("escondido");
}

function mostrarRevisao() {
    const lista = document.getElementById("lista-revisao");
    lista.innerHTML = "";

    if (respostasUsuario.length === 0) {
        lista.innerHTML = "<p>Nenhuma resposta registrada.</p>";
        telaResultado.classList.add("escondido");
        telaRevisao.classList.remove("escondido");
        return;
    }

    const resumo = document.createElement("div");
    resumo.className = "gabarito-resumo";
    resumo.innerHTML = `
        <div class="gabarito-card">
            <span class="gabarito-titulo">Acertos</span>
            <strong>${acertos}</strong>
        </div>
        <div class="gabarito-card">
            <span class="gabarito-titulo">Erros</span>
            <strong>${erros}</strong>
        </div>
        <div class="gabarito-card destaque">
            <span class="gabarito-titulo">Gabarito final</span>
            <strong>${respostasUsuario.length} questões</strong>
        </div>
    `;
    lista.appendChild(resumo);

    respostasUsuario.forEach((item, index) => {
        const elemento = document.createElement("div");
        elemento.className = `revisao-item ${item.acertou ? "correta" : "errada"}`;

        const titulo = document.createElement("h3");
        titulo.textContent = `Questão ${index + 1} — ${item.acertou ? "✅ Acertou" : "❌ Errou"}`;

        const suaResposta = document.createElement("p");
        suaResposta.innerHTML = `<strong>Sua resposta:</strong> ${item.resposta}`;

        const respostaCorreta = document.createElement("p");
        respostaCorreta.className = "resposta-correta";
        const textoCorreto = encontrarTextoAlternativa(item.questao, item.correta);
        respostaCorreta.innerHTML = `<strong>Resposta correta:</strong> ${item.correta}${textoCorreto ? ` — ${textoCorreto}` : ""}`;

        elemento.appendChild(titulo);
        elemento.appendChild(suaResposta);
        elemento.appendChild(respostaCorreta);

        if (!item.acertou) {
            const explicacao = gerarExplicacaoQuestao(item.questao, item.resposta);
            const blocoExplicacao = document.createElement("div");
            blocoExplicacao.className = "explicacao-questao";
            blocoExplicacao.innerHTML = `
                <p><strong>Por que a alternativa correta?</strong></p>
                <p>${explicacao.explicacao}</p>
                <p><strong>Conceito:</strong> ${explicacao.conceito}</p>
            `;
            elemento.appendChild(blocoExplicacao);
        }

        lista.appendChild(elemento);
    });

    telaResultado.classList.add("escondido");
    telaRevisao.classList.remove("escondido");
}

function voltarResultado() {
    telaRevisao.classList.add("escondido");
    telaResultado.classList.remove("escondido");
}

function novoSimulado() {
    telaResultado.classList.add("escondido");
    telaSimulado.classList.add("escondido");
    telaRevisao.classList.add("escondido");
    telaConfiguracao.classList.remove("escondido");
    window.scrollTo({ top: 0, behavior: "smooth" });
}

function voltarAoInicio() {
    indiceAtual = 0;
    acertos = 0;
    erros = 0;
    respostaSelecionada = null;
    respostasUsuario = [];
    questoesSimulado = [];
    todasQuestoes = [];

    telaSimulado.classList.add("escondido");
    telaResultado.classList.add("escondido");
    telaRevisao.classList.add("escondido");
    telaConfiguracao.classList.remove("escondido");

    window.scrollTo({ top: 0, behavior: "smooth" });
}

function extrairUrlsImagens(questao) {
    const urls = [];

    if (Array.isArray(questao?.files) && questao.files.length > 0) {
        questao.files.forEach((arquivo) => {
            let url = "";
            if (typeof arquivo === "string") url = arquivo;
            else if (arquivo?.url) url = arquivo.url;
            else if (arquivo?.src) url = arquivo.src;
            else if (arquivo?.image) url = arquivo.image;

            if (url && !urls.includes(url)) urls.push(url);
        });
    }

    if (questao?.context) {
        const regexMarkdown = /!\[([^\]]*)\]\(([^)]+)\)/g;
        let match;
        while ((match = regexMarkdown.exec(questao.context))) {
            const url = String(match[2]).trim().replace(/^<|>$/g, "");
            if (url && !urls.includes(url)) urls.push(url);
        }

        const regexHtml = /<img[^>]+src=["']([^"']+)["'][^>]*>/gi;
        while ((match = regexHtml.exec(questao.context))) {
            const url = String(match[1]).trim();
            if (url && !urls.includes(url)) urls.push(url);
        }
    }

    return urls.filter((url) => !!url && !String(url).includes("broken-image.svg"));
}

function mostrarArquivos(questao) {
    const container = document.getElementById("arquivos-questao");
    container.innerHTML = "";

    const urls = extrairUrlsImagens(questao);
    if (urls.length === 0) return;

    urls.forEach((url) => {
        const img = document.createElement("img");
        img.src = url;
        img.alt = "Imagem da questão do ENEM";
        img.loading = "lazy";
        img.decoding = "async";
        img.className = "questao-imagem";
        img.onerror = () => {
            img.style.display = "none";
        };
        container.appendChild(img);
    });
}

const btnLer = document.getElementById("btn-ler");
const btnFontAumentar = document.getElementById("btn-font-aumentar");
const btnFontDiminuir = document.getElementById("btn-font-diminuir");

function aplicarPreferencias() {
    document.body.classList.add("dark-theme");
    document.body.classList.remove("high-contrast");

    const tamanho = localStorage.getItem("simulado_font_size");
    if (tamanho) document.documentElement.style.fontSize = tamanho + "px";
}

function aumentarFonte() {
    const atual = parseInt(getComputedStyle(document.documentElement).fontSize, 10) || 16;
    const novo = Math.min(atual + 1, 24);
    document.documentElement.style.fontSize = novo + "px";
    localStorage.setItem("simulado_font_size", novo);
}

function diminuirFonte() {
    const atual = parseInt(getComputedStyle(document.documentElement).fontSize, 10) || 16;
    const novo = Math.max(atual - 1, 12);
    document.documentElement.style.fontSize = novo + "px";
    localStorage.setItem("simulado_font_size", novo);
}

function lerQuestao() {
    if (!("speechSynthesis" in window)) {
        alert("Leitura por voz não suportada neste navegador.");
        return;
    }

    const titulo = document.getElementById("titulo-questao")?.textContent || "";
    const contexto = document.getElementById("contexto-questao")?.innerText || "";
    const alternativas = Array.from(document.querySelectorAll(".alternativa span.letra"))
        .map((el) => {
            const parent = el.parentElement;
            const texto = parent ? parent.innerText.replace(el.innerText, "").trim() : "";
            return `${el.textContent}. ${texto}`;
        })
        .join(" ");

    const textoCompleto = [titulo, contexto, alternativas].filter(Boolean).join("\n");
    if (!textoCompleto) {
        alert("Nada para ler no momento.");
        return;
    }

    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(textoCompleto);
    u.lang = "pt-BR";
    u.rate = 1;
    window.speechSynthesis.speak(u);
}

document.addEventListener("keydown", (e) => {
    const active = document.activeElement;
    if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.isContentEditable)) {
        return;
    }

    const key = (e.key || "").toLowerCase();
    if (key === "r") lerQuestao();
    else if (key === "+" || key === "=") aumentarFonte();
    else if (key === "-") diminuirFonte();
});

if (btnLer) btnLer.addEventListener("click", lerQuestao);
if (btnFontAumentar) btnFontAumentar.addEventListener("click", aumentarFonte);
if (btnFontDiminuir) btnFontDiminuir.addEventListener("click", diminuirFonte);

document.addEventListener("DOMContentLoaded", aplicarPreferencias);
