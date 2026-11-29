<?php
/**
 * VotoSecreto - Scouts de Aragón
 * Simple File-Based API for Multi-Device Synchronization
 */

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit;
}

$dataDir = __DIR__ . '/data';
if (!file_exists($dataDir)) {
    @mkdir($dataDir, 0777, true);
}

$dataFile = $dataDir . '/storage.json';
if (!file_exists($dataFile)) {
    file_put_contents($dataFile, json_encode([
        'polls' => [],
        'tokens' => [],
        'ballots' => []
    ]));
}

function getStore($file) {
    $content = @file_get_contents($file);
    $json = json_decode($content, true);
    if (!is_array($json)) {
        return ['polls' => [], 'tokens' => [], 'ballots' => []];
    }
    return $json;
}

function saveStore($file, $data) {
    $fp = fopen($file, 'c+');
    if ($fp && flock($fp, LOCK_EX)) {
        ftruncate($fp, 0);
        rewind($fp);
        fwrite($fp, json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
        fflush($fp);
        flock($fp, LOCK_UN);
        fclose($fp);
        return true;
    }
    return false;
}

$action = isset($_GET['action']) ? $_GET['action'] : '';

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $store = getStore($dataFile);

    if ($action === 'get_polls') {
        echo json_encode(['success' => true, 'polls' => $store['polls']]);
        exit;
    }

    if ($action === 'get_poll_data') {
        $pollId = isset($_GET['pollId']) ? $_GET['pollId'] : '';
        $poll = null;
        foreach ($store['polls'] as $p) {
            if ($p['id'] === $pollId) {
                $poll = $p;
                break;
            }
        }
        $tokens = isset($store['tokens'][$pollId]) ? $store['tokens'][$pollId] : [];
        $ballots = isset($store['ballots'][$pollId]) ? $store['ballots'][$pollId] : [];
        echo json_encode([
            'success' => true,
            'poll' => $poll,
            'tokens' => $tokens,
            'ballots' => $ballots
        ]);
        exit;
    }

    if ($action === 'verify_token') {
        $token = isset($_GET['token']) ? strtoupper(trim($_GET['token'])) : '';
        $matchingPoll = null;
        $foundToken = null;

        foreach ($store['polls'] as $p) {
            $pTokens = isset($store['tokens'][$p['id']]) ? $store['tokens'][$p['id']] : [];
            foreach ($pTokens as $t) {
                if (strtoupper($t['token']) === $token) {
                    $matchingPoll = $p;
                    $foundToken = $t;
                    break 2;
                }
            }
        }

        if (!$foundToken) {
            echo json_encode(['success' => false, 'error' => 'Código no encontrado en el padrón.']);
            exit;
        }

        if ($foundToken['status'] === 'used') {
            echo json_encode(['success' => false, 'error' => 'Este código ya ha sido consumido.']);
            exit;
        }

        if ($matchingPoll['status'] !== 'active') {
            echo json_encode(['success' => false, 'error' => 'La votación se encuentra cerrada.']);
            exit;
        }

        echo json_encode([
            'success' => true,
            'valid' => true,
            'poll' => $matchingPoll,
            'token' => $foundToken['token']
        ]);
        exit;
    }
}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $input = json_decode(file_get_contents('php://input'), true);
    if (!is_array($input)) {
        http_response_code(400);
        echo json_encode(['success' => false, 'error' => 'Invalid JSON']);
        exit;
    }

    $store = getStore($dataFile);

    if ($action === 'sync_all') {
        // Admin pushes updated polls and tokens
        if (isset($input['polls'])) $store['polls'] = $input['polls'];
        if (isset($input['tokens'])) $store['tokens'] = $input['tokens'];
        if (isset($input['ballots'])) $store['ballots'] = $input['ballots'];
        saveStore($dataFile, $store);
        echo json_encode(['success' => true]);
        exit;
    }

    if ($action === 'cast_vote') {
        $pollId = isset($input['pollId']) ? $input['pollId'] : '';
        $token = isset($input['token']) ? strtoupper(trim($input['token'])) : '';
        $selections = isset($input['selections']) ? $input['selections'] : [];

        if (!$pollId || !$token || empty($selections)) {
            echo json_encode(['success' => false, 'error' => 'Datos incompletos']);
            exit;
        }

        // Verify poll is active
        $poll = null;
        foreach ($store['polls'] as $p) {
            if ($p['id'] === $pollId) {
                $poll = $p;
                break;
            }
        }
        if (!$poll || $poll['status'] !== 'active') {
            echo json_encode(['success' => false, 'error' => 'Votación no activa']);
            exit;
        }

        // Verify and quench token
        $pTokens = isset($store['tokens'][$pollId]) ? $store['tokens'][$pollId] : [];
        $tokenIndex = -1;
        foreach ($pTokens as $idx => $t) {
            if (strtoupper($t['token']) === $token) {
                $tokenIndex = $idx;
                break;
            }
        }

        if ($tokenIndex === -1) {
            echo json_encode(['success' => false, 'error' => 'Token no encontrado']);
            exit;
        }

        if ($pTokens[$tokenIndex]['status'] === 'used') {
            echo json_encode(['success' => false, 'error' => 'Este código ya ha sido consumido']);
            exit;
        }

        // Quench token
        $timestamp = date('c');
        $store['tokens'][$pollId][$tokenIndex]['status'] = 'used';
        $store['tokens'][$pollId][$tokenIndex]['usedAt'] = $timestamp;

        // Create anonymous ballot
        $receiptHash = hash('sha256', $pollId . ':' . $token . ':' . $timestamp . ':' . uniqid('', true));
        if (!isset($store['ballots'][$pollId])) {
            $store['ballots'][$pollId] = [];
        }
        $store['ballots'][$pollId][] = [
            'id' => uniqid('ballot_', true),
            'pollId' => $pollId,
            'selections' => $selections,
            'castAt' => $timestamp,
            'receiptHash' => $receiptHash
        ];

        saveStore($dataFile, $store);
        echo json_encode([
            'success' => true,
            'receiptHash' => $receiptHash,
            'timestamp' => $timestamp
        ]);
        exit;
    }
}

echo json_encode(['success' => false, 'error' => 'Acción no reconocida']);
