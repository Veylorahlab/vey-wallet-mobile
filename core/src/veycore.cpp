// Copyright (c) 2026, The Veylorah Project
// SPDX-License-Identifier: BSD-3-Clause
//
// JSON command bridge over the Veylorah wallet API (wallet/api/wallet2_api.h).
// See include/veycore.h for the calling convention and docs/core-api.md for
// the command list.

#include "veycore.h"

#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <map>
#include <memory>
#include <mutex>
#include <optional>
#include <set>
#include <shared_mutex>
#include <stdexcept>
#include <string>
#include <vector>

#define RAPIDJSON_HAS_STDSTRING 1
#include "rapidjson/document.h"
#include "rapidjson/stringbuffer.h"
#include "rapidjson/writer.h"

#include "wallet/api/wallet2_api.h"

#if defined(__APPLE__)
#include <TargetConditionals.h>
#if TARGET_OS_IPHONE
#include <libkern/OSCacheControl.h>
// The proof-of-work library links a code generator that calls this compiler-runtime routine, which iOS
// does not provide. The wallet never runs that code; this keeps the static library linkable.
extern "C" void __clear_cache(void *begin, void *end) {
  sys_icache_invalidate(begin, static_cast<size_t>(static_cast<char *>(end) - static_cast<char *>(begin)));
}
#endif
#endif

namespace {

using Json = rapidjson::Document;
using Writer = rapidjson::Writer<rapidjson::StringBuffer>;

struct CmdError : std::runtime_error {
  using std::runtime_error::runtime_error;
};

// ---- global state ---------------------------------------------------------
std::mutex g_op;              // serialises commands that change or walk the wallet
std::shared_mutex g_life;     // guards the wallet pointer itself
Veylorah::Wallet *g_wallet = nullptr;
Veylorah::NetworkType g_nettype = Veylorah::MAINNET;
std::map<uint64_t, Veylorah::PendingTransaction *> g_pending;
uint64_t g_next_pending = 1;
bool g_log_ready = false;

Veylorah::WalletManager *manager() { return Veylorah::WalletManagerFactory::getWalletManager(); }

// ---- argument helpers -----------------------------------------------------
std::string str_arg(const Json &req, const char *key, const char *fallback = nullptr) {
  auto it = req.FindMember(key);
  if (it == req.MemberEnd() || it->value.IsNull()) {
    if (fallback) return fallback;
    throw CmdError(std::string("missing argument: ") + key);
  }
  if (!it->value.IsString()) throw CmdError(std::string("argument must be a string: ") + key);
  return std::string(it->value.GetString(), it->value.GetStringLength());
}

uint64_t u64_arg(const Json &req, const char *key, uint64_t fallback) {
  auto it = req.FindMember(key);
  if (it == req.MemberEnd() || it->value.IsNull()) return fallback;
  if (it->value.IsUint64()) return it->value.GetUint64();
  if (it->value.IsString()) {
    const std::string s(it->value.GetString(), it->value.GetStringLength());
    if (s.empty() || s.find_first_not_of("0123456789") != std::string::npos || s.size() > 20)
      throw CmdError(std::string("argument must be an unsigned integer: ") + key);
    errno = 0;
    char *end = nullptr;
    const unsigned long long v = std::strtoull(s.c_str(), &end, 10);
    if (errno != 0 || *end != '\0') throw CmdError(std::string("argument out of range: ") + key);
    return static_cast<uint64_t>(v);
  }
  throw CmdError(std::string("argument must be an unsigned integer: ") + key);
}

bool bool_arg(const Json &req, const char *key, bool fallback) {
  auto it = req.FindMember(key);
  if (it == req.MemberEnd() || it->value.IsNull()) return fallback;
  if (!it->value.IsBool()) throw CmdError(std::string("argument must be a boolean: ") + key);
  return it->value.GetBool();
}

Veylorah::NetworkType nettype_arg(const Json &req) {
  const std::string n = str_arg(req, "nettype", "mainnet");
  if (n == "mainnet") return Veylorah::MAINNET;
  if (n == "testnet") return Veylorah::TESTNET;
  if (n == "stagenet") return Veylorah::STAGENET;
  throw CmdError("unknown nettype: " + n);
}

const char *nettype_name(Veylorah::NetworkType t) {
  switch (t) {
    case Veylorah::TESTNET: return "testnet";
    case Veylorah::STAGENET: return "stagenet";
    default: return "mainnet";
  }
}

Veylorah::PendingTransaction::Priority priority_arg(const Json &req) {
  const uint64_t p = u64_arg(req, "priority", 0);
  if (p > 3) throw CmdError("priority must be 0..3");
  return static_cast<Veylorah::PendingTransaction::Priority>(p);
}

void kv(Writer &w, const char *k, const std::string &v) { w.Key(k); w.String(v); }
void kv(Writer &w, const char *k, const char *v) { w.Key(k); w.String(v); }
void kv(Writer &w, const char *k, bool v) { w.Key(k); w.Bool(v); }
void kvu(Writer &w, const char *k, uint64_t v) { w.Key(k); w.Uint64(v); }
// atomic amounts go out as strings: they do not fit a JavaScript number
void kva(Writer &w, const char *k, uint64_t v) { w.Key(k); w.String(std::to_string(v)); }

Veylorah::Wallet *need_wallet() {
  if (!g_wallet) throw CmdError("no wallet is open");
  return g_wallet;
}

void check_wallet(Veylorah::Wallet *w, const char *what) {
  int status = 0;
  std::string err;
  w->statusWithErrorString(status, err);
  if (status != Veylorah::Wallet::Status_Ok)
    throw CmdError(err.empty() ? std::string(what) + " failed" : err);
}

void drop_pending() {
  for (auto &p : g_pending)
    if (g_wallet) g_wallet->disposeTransaction(p.second);
  g_pending.clear();
}

void close_wallet_locked(bool store) {
  if (!g_wallet) return;
  drop_pending();
  g_wallet->pauseRefresh();
  manager()->closeWallet(g_wallet, store);
  g_wallet = nullptr;
}

// Takes ownership of a freshly made wallet or throws with its error.
void adopt(Veylorah::Wallet *w, Veylorah::NetworkType nettype, const char *what) {
  if (!w) throw CmdError(std::string(what) + " failed");
  int status = 0;
  std::string err;
  w->statusWithErrorString(status, err);
  if (status != Veylorah::Wallet::Status_Ok) {
    manager()->closeWallet(w, false);
    throw CmdError(err.empty() ? std::string(what) + " failed" : err);
  }
  std::unique_lock<std::shared_mutex> life(g_life);
  g_wallet = w;
  g_nettype = nettype;
}

void require_closed() {
  if (g_wallet) throw CmdError("a wallet is already open");
}

// ---- commands -------------------------------------------------------------
void cmd_init(const Json &req, Writer &out) {
  const std::string log_path = str_arg(req, "logPath", "");
  const uint64_t level = u64_arg(req, "logLevel", 0);
  if (!g_log_ready && !log_path.empty()) {
    Veylorah::Wallet::init("veycore", "veycore", log_path, false);
    g_log_ready = true;
  }
  Veylorah::WalletManagerFactory::setLogLevel(static_cast<int>(level > 4 ? 4 : level));
  kv(out, "api", "1");
}

void cmd_wallet_exists(const Json &req, Writer &out) {
  kv(out, "exists", manager()->walletExists(str_arg(req, "path")));
}

void write_identity(Veylorah::Wallet *w, Writer &out) {
  kv(out, "address", w->address(0, 0));
  kv(out, "viewOnly", w->watchOnly());
  kv(out, "nettype", nettype_name(w->nettype()));
}

void cmd_create(const Json &req, Writer &out) {
  require_closed();
  const auto nettype = nettype_arg(req);
  auto *w = manager()->createWallet(str_arg(req, "path"), str_arg(req, "password"),
                                    str_arg(req, "language", "English"), nettype);
  adopt(w, nettype, "create wallet");
  write_identity(g_wallet, out);
  // The only time the seed leaves the core unasked: the caller shows it once.
  kv(out, "seed", g_wallet->seed());
}

void cmd_restore(const Json &req, Writer &out) {
  require_closed();
  const auto nettype = nettype_arg(req);
  auto *w = manager()->recoveryWallet(str_arg(req, "path"), str_arg(req, "password"), str_arg(req, "seed"),
                                      nettype, u64_arg(req, "restoreHeight", 0), 1,
                                      str_arg(req, "seedOffset", ""));
  adopt(w, nettype, "restore wallet");
  write_identity(g_wallet, out);
}

void cmd_restore_keys(const Json &req, Writer &out) {
  require_closed();
  const auto nettype = nettype_arg(req);
  // An empty spend key makes a view-only wallet.
  auto *w = manager()->createWalletFromKeys(str_arg(req, "path"), str_arg(req, "password"),
                                            str_arg(req, "language", "English"), nettype,
                                            u64_arg(req, "restoreHeight", 0), str_arg(req, "address"),
                                            str_arg(req, "viewKey"), str_arg(req, "spendKey", ""));
  adopt(w, nettype, "restore wallet from keys");
  write_identity(g_wallet, out);
}

void cmd_open(const Json &req, Writer &out) {
  require_closed();
  const auto nettype = nettype_arg(req);
  auto *w = manager()->openWallet(str_arg(req, "path"), str_arg(req, "password"), nettype);
  adopt(w, nettype, "open wallet");
  write_identity(g_wallet, out);
}

void cmd_close(const Json &req, Writer &) {
  std::unique_lock<std::shared_mutex> life(g_life);
  close_wallet_locked(bool_arg(req, "store", true));
}

void cmd_store(const Json &, Writer &) {
  auto *w = need_wallet();
  if (!w->store("")) check_wallet(w, "store");
}

void cmd_seed(const Json &req, Writer &out) {
  auto *w = need_wallet();
  if (str_arg(req, "password") != w->getPassword()) throw CmdError("wrong password");
  if (w->watchOnly()) throw CmdError("a view-only wallet has no seed");
  kv(out, "seed", w->seed());
}

void cmd_view_keys(const Json &req, Writer &out) {
  auto *w = need_wallet();
  if (str_arg(req, "password") != w->getPassword()) throw CmdError("wrong password");
  kv(out, "address", w->address(0, 0));
  kv(out, "viewKey", w->secretViewKey());
}

void cmd_change_password(const Json &req, Writer &) {
  auto *w = need_wallet();
  if (str_arg(req, "password") != w->getPassword()) throw CmdError("wrong password");
  if (!w->setPassword(str_arg(req, "newPassword"))) check_wallet(w, "change password");
}

void cmd_set_node(const Json &req, Writer &out) {
  auto *w = need_wallet();
  const std::string address = str_arg(req, "address");
  w->pauseRefresh();
  const bool ok = w->init(address, 0, str_arg(req, "user", ""), str_arg(req, "password", ""),
                          bool_arg(req, "ssl", false), false, str_arg(req, "proxy", ""));
  if (!ok) check_wallet(w, "connect to node");
  w->setTrustedDaemon(bool_arg(req, "trusted", false));
  const uint64_t interval = u64_arg(req, "refreshIntervalMs", 10000);
  w->setAutoRefreshInterval(static_cast<int>(interval > 600000 ? 600000 : interval));
  if (bool_arg(req, "autoRefresh", true)) w->startRefresh();
  kv(out, "address", address);
}

void cmd_set_restore_height(const Json &req, Writer &) {
  need_wallet()->setRefreshFromBlockHeight(u64_arg(req, "height", 0));
}

void cmd_refresh(const Json &, Writer &out) {
  auto *w = need_wallet();
  if (!w->refresh()) check_wallet(w, "refresh");
  kvu(out, "walletHeight", w->blockChainHeight());
}

void cmd_rescan(const Json &, Writer &) {
  need_wallet()->rescanBlockchainAsync();
}

// Not serialised by g_op: must stay responsive while a transfer is being built.
void cmd_status(const Json &, Writer &out) {
  std::shared_lock<std::shared_mutex> life(g_life);
  if (!g_wallet) {
    kv(out, "open", false);
    return;
  }
  auto *w = g_wallet;
  kv(out, "open", true);
  Veylorah::Wallet::ConnectionStatus conn = Veylorah::Wallet::ConnectionStatus_Disconnected;
  try {
    conn = w->connected();
  } catch (const std::exception &) { // no node configured yet on a freshly opened wallet
  }
  kv(out, "connection", conn == Veylorah::Wallet::ConnectionStatus_Connected ? "connected"
                        : conn == Veylorah::Wallet::ConnectionStatus_WrongVersion ? "wrongVersion"
                        : "disconnected");
  const bool connected = conn == Veylorah::Wallet::ConnectionStatus_Connected;
  kv(out, "synced", connected && w->synchronized());
  kvu(out, "walletHeight", w->blockChainHeight());
  kvu(out, "nodeHeight", connected ? w->daemonBlockChainHeight() : 0);
  kva(out, "balance", w->balance(0));
  kva(out, "unlocked", w->unlockedBalance(0));
  kv(out, "viewOnly", w->watchOnly());
  kv(out, "nettype", nettype_name(w->nettype()));
  // true once the node is on the FCMP++ rules (protocol v17 and later)
  kv(out, "fcmpActive", connected && w->useForkRules(17, 0));
}

void cmd_addresses(const Json &, Writer &out) {
  auto *w = need_wallet();
  out.Key("addresses");
  out.StartArray();
  const size_t n = w->numSubaddresses(0);
  for (size_t i = 0; i < n; ++i) {
    out.StartObject();
    kvu(out, "index", i);
    kv(out, "address", w->address(0, static_cast<uint32_t>(i)));
    kv(out, "label", w->getSubaddressLabel(0, static_cast<uint32_t>(i)));
    out.EndObject();
  }
  out.EndArray();
}

void cmd_new_address(const Json &req, Writer &out) {
  auto *w = need_wallet();
  w->addSubaddress(0, str_arg(req, "label", ""));
  const uint32_t index = static_cast<uint32_t>(w->numSubaddresses(0) - 1);
  kvu(out, "index", index);
  kv(out, "address", w->address(0, index));
}

void cmd_set_address_label(const Json &req, Writer &) {
  auto *w = need_wallet();
  const uint64_t index = u64_arg(req, "index", 0);
  if (index >= w->numSubaddresses(0)) throw CmdError("no such address");
  w->setSubaddressLabel(0, static_cast<uint32_t>(index), str_arg(req, "label"));
}

void cmd_validate_address(const Json &req, Writer &out) {
  const auto nettype = g_wallet ? g_wallet->nettype() : nettype_arg(req);
  kv(out, "valid", Veylorah::Wallet::addressValid(str_arg(req, "address"), nettype));
}

void cmd_make_uri(const Json &req, Writer &out) {
  auto *w = need_wallet();
  std::string err;
  const std::string uri = w->make_uri(str_arg(req, "address"), "", u64_arg(req, "amount", 0),
                                      str_arg(req, "description", ""), str_arg(req, "recipient", ""), err);
  if (uri.empty()) throw CmdError(err.empty() ? "could not build a payment URI" : err);
  kv(out, "uri", uri);
}

void cmd_parse_uri(const Json &req, Writer &out) {
  auto *w = need_wallet();
  std::string address, payment_id, description, recipient, err;
  std::vector<std::string> unknown;
  uint64_t amount = 0;
  if (!w->parse_uri(str_arg(req, "uri"), address, payment_id, amount, description, recipient, unknown, err))
    throw CmdError(err.empty() ? "not a Veylorah payment URI" : err);
  kv(out, "address", address);
  kva(out, "amount", amount);
  kv(out, "description", description);
  kv(out, "recipient", recipient);
}

void cmd_estimate_fee(const Json &req, Writer &out) {
  auto *w = need_wallet();
  const std::string address = str_arg(req, "address");
  if (!Veylorah::Wallet::addressValid(address, w->nettype())) throw CmdError("invalid address");
  kva(out, "fee", w->estimateTransactionFee({{address, u64_arg(req, "amount", 0)}}, priority_arg(req)));
}

void cmd_create_tx(const Json &req, Writer &out) {
  auto *w = need_wallet();
  if (w->watchOnly()) throw CmdError("a view-only wallet cannot send");
  const std::string address = str_arg(req, "address");
  if (!Veylorah::Wallet::addressValid(address, w->nettype())) throw CmdError("invalid address");
  std::optional<uint64_t> amount;
  if (!bool_arg(req, "sweepAll", false)) {
    amount = u64_arg(req, "amount", 0);
    if (*amount == 0) throw CmdError("amount must be greater than zero");
  }
  auto *tx = w->createTransaction(address, "", amount, 0, priority_arg(req), 0, {});
  if (!tx) throw CmdError("could not build the transaction");
  if (tx->status() != Veylorah::PendingTransaction::Status_Ok) {
    const std::string err = tx->errorString();
    w->disposeTransaction(tx);
    throw CmdError(err.empty() ? "could not build the transaction" : err);
  }
  const uint64_t id = g_next_pending++;
  g_pending[id] = tx;
  kvu(out, "id", id);
  kva(out, "amount", tx->amount());
  kva(out, "fee", tx->fee());
  kvu(out, "txCount", tx->txCount());
  kv(out, "address", address);
}

Veylorah::PendingTransaction *pending_arg(const Json &req, uint64_t &id) {
  id = u64_arg(req, "id", 0);
  auto it = g_pending.find(id);
  if (it == g_pending.end()) throw CmdError("no such pending transaction");
  return it->second;
}

void cmd_commit_tx(const Json &req, Writer &out) {
  auto *w = need_wallet();
  uint64_t id = 0;
  auto *tx = pending_arg(req, id);
  const std::vector<std::string> txids = tx->txid(); // read before commit, which consumes the pending set
  const bool ok = tx->commit();
  const std::string err = ok ? std::string() : tx->errorString();
  const std::string note = str_arg(req, "note", "");
  g_pending.erase(id);
  if (ok && !note.empty())
    for (const auto &txid : txids) w->setUserNote(txid, note);
  w->disposeTransaction(tx);
  if (!ok) throw CmdError(err.empty() ? "the node rejected the transaction" : err);
  out.Key("txids");
  out.StartArray();
  for (const auto &txid : txids) out.String(txid);
  out.EndArray();
  w->store("");
}

void cmd_cancel_tx(const Json &req, Writer &) {
  auto *w = need_wallet();
  uint64_t id = 0;
  auto *tx = pending_arg(req, id);
  g_pending.erase(id);
  w->disposeTransaction(tx);
}

void cmd_history(const Json &, Writer &out) {
  auto *w = need_wallet();
  auto *h = w->history();
  h->refresh();
  out.Key("transactions");
  out.StartArray();
  for (auto *t : h->getAll()) {
    out.StartObject();
    kv(out, "txid", t->hash());
    kv(out, "direction", t->direction() == Veylorah::TransactionInfo::Direction_In ? "in" : "out");
    kva(out, "amount", t->amount());
    kva(out, "fee", t->fee());
    kvu(out, "height", t->blockHeight());
    kvu(out, "confirmations", t->confirmations());
    kvu(out, "timestamp", static_cast<uint64_t>(t->timestamp()));
    kv(out, "pending", t->isPending());
    kv(out, "failed", t->isFailed());
    kv(out, "coinbase", t->isCoinbase());
    kv(out, "note", t->description());
    kv(out, "label", t->label());
    out.Key("destinations");
    out.StartArray();
    for (const auto &d : t->transfers()) {
      out.StartObject();
      kv(out, "address", d.address);
      kva(out, "amount", d.amount);
      out.EndObject();
    }
    out.EndArray();
    out.EndObject();
  }
  out.EndArray();
}

void cmd_set_tx_note(const Json &req, Writer &) {
  auto *w = need_wallet();
  if (!w->setUserNote(str_arg(req, "txid"), str_arg(req, "note"))) throw CmdError("could not save the note");
}

void cmd_contacts(const Json &, Writer &out) {
  auto *book = need_wallet()->addressBook();
  book->refresh();
  out.Key("contacts");
  out.StartArray();
  for (auto *row : book->getAll()) {
    out.StartObject();
    kvu(out, "id", row->getRowId());
    kv(out, "address", row->getAddress());
    kv(out, "name", row->getDescription());
    out.EndObject();
  }
  out.EndArray();
}

void cmd_add_contact(const Json &req, Writer &) {
  auto *w = need_wallet();
  auto *book = w->addressBook();
  if (!book->addRow(str_arg(req, "address"), "", str_arg(req, "name")))
    throw CmdError(book->errorString().empty() ? "could not add the contact" : book->errorString());
  w->store("");
}

void cmd_delete_contact(const Json &req, Writer &) {
  auto *w = need_wallet();
  auto *book = w->addressBook();
  if (!book->deleteRow(static_cast<std::size_t>(u64_arg(req, "id", 0))))
    throw CmdError("no such contact");
  w->store("");
}

void cmd_rename_contact(const Json &req, Writer &) {
  auto *w = need_wallet();
  auto *book = w->addressBook();
  if (!book->setDescription(static_cast<std::size_t>(u64_arg(req, "id", 0)), str_arg(req, "name")))
    throw CmdError("no such contact");
  w->store("");
}

void cmd_export_view_only(const Json &req, Writer &) {
  auto *w = need_wallet();
  if (str_arg(req, "password") != w->getPassword()) throw CmdError("wrong password");
  if (!w->createWatchOnly(str_arg(req, "path"), str_arg(req, "newPassword"), "English"))
    check_wallet(w, "export view-only wallet");
}

using Handler = void (*)(const Json &, Writer &);
struct Entry { const char *name; Handler fn; };

const Entry kCommands[] = {
  {"init", cmd_init},
  {"walletExists", cmd_wallet_exists},
  {"create", cmd_create},
  {"restore", cmd_restore},
  {"restoreKeys", cmd_restore_keys},
  {"open", cmd_open},
  {"close", cmd_close},
  {"store", cmd_store},
  {"seed", cmd_seed},
  {"viewKeys", cmd_view_keys},
  {"changePassword", cmd_change_password},
  {"setNode", cmd_set_node},
  {"setRestoreHeight", cmd_set_restore_height},
  {"refresh", cmd_refresh},
  {"rescan", cmd_rescan},
  {"addresses", cmd_addresses},
  {"newAddress", cmd_new_address},
  {"setAddressLabel", cmd_set_address_label},
  {"validateAddress", cmd_validate_address},
  {"makeUri", cmd_make_uri},
  {"parseUri", cmd_parse_uri},
  {"estimateFee", cmd_estimate_fee},
  {"createTx", cmd_create_tx},
  {"commitTx", cmd_commit_tx},
  {"cancelTx", cmd_cancel_tx},
  {"history", cmd_history},
  {"setTxNote", cmd_set_tx_note},
  {"contacts", cmd_contacts},
  {"addContact", cmd_add_contact},
  {"deleteContact", cmd_delete_contact},
  {"renameContact", cmd_rename_contact},
  {"exportViewOnly", cmd_export_view_only},
};

std::string fail(const std::string &message) {
  rapidjson::StringBuffer buf;
  Writer w(buf);
  w.StartObject();
  kv(w, "ok", false);
  kv(w, "error", message);
  w.EndObject();
  return std::string(buf.GetString(), buf.GetSize());
}

std::string dispatch(const char *request_json) {
  if (!request_json) return fail("empty request");
  Json req;
  req.Parse(request_json);
  if (req.HasParseError() || !req.IsObject()) return fail("request is not a JSON object");
  std::string cmd;
  try {
    cmd = str_arg(req, "cmd");
  } catch (const CmdError &e) {
    return fail(e.what());
  }

  rapidjson::StringBuffer buf;
  Writer out(buf);
  out.StartObject();
  kv(out, "ok", true);
  try {
    if (cmd == "status") {
      cmd_status(req, out);
    } else {
      Handler fn = nullptr;
      for (const auto &e : kCommands)
        if (cmd == e.name) { fn = e.fn; break; }
      if (!fn) return fail("unknown command: " + cmd);
      std::lock_guard<std::mutex> op(g_op);
      fn(req, out);
    }
  } catch (const CmdError &e) {
    return fail(e.what());
  } catch (const std::exception &e) {
    return fail(std::string("internal error: ") + e.what());
  } catch (...) {
    return fail("internal error");
  }
  out.EndObject();
  return std::string(buf.GetString(), buf.GetSize());
}

} // namespace

extern "C" char *veycore_call(const char *request_json) {
  const std::string res = dispatch(request_json);
  char *out = static_cast<char *>(std::malloc(res.size() + 1));
  if (!out) return nullptr;
  std::memcpy(out, res.c_str(), res.size() + 1);
  return out;
}

extern "C" void veycore_free(char *response) { std::free(response); }
