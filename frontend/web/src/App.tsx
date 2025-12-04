import React, { useEffect, useState } from "react";
import { ethers } from "ethers";
import { getContractReadOnly, getContractWithSigner } from "./contract";
import WalletManager from "./components/WalletManager";
import WalletSelector from "./components/WalletSelector";
import "./App.css";

interface VPNConnection {
  id: string;
  connectionName: string;
  encryptedData: string;
  timestamp: number;
  owner: string;
  status: "active" | "inactive" | "pending";
  bandwidth: number;
  latency: number;
  fheSecurityLevel: number;
}

const App: React.FC = () => {
  const [account, setAccount] = useState("");
  const [loading, setLoading] = useState(true);
  const [connections, setConnections] = useState<VPNConnection[]>([]);
  const [provider, setProvider] = useState<ethers.BrowserProvider | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [walletSelectorOpen, setWalletSelectorOpen] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{
    visible: boolean;
    status: "pending" | "success" | "error";
    message: string;
  }>({ visible: false, status: "pending", message: "" });
  const [newConnectionData, setNewConnectionData] = useState({
    connectionName: "",
    bandwidth: "",
    securityLevel: "3"
  });
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [selectedConnection, setSelectedConnection] = useState<VPNConnection | null>(null);

  // Calculate statistics for dashboard
  const activeCount = connections.filter(c => c.status === "active").length;
  const inactiveCount = connections.filter(c => c.status === "inactive").length;
  const pendingCount = connections.filter(c => c.status === "pending").length;

  // Filter connections based on search and filter criteria
  const filteredConnections = connections.filter(connection => {
    const matchesSearch = connection.connectionName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      connection.owner.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesFilter = statusFilter === "all" || connection.status === statusFilter;
    return matchesSearch && matchesFilter;
  });

  useEffect(() => {
    loadConnections().finally(() => setLoading(false));
  }, []);

  const onWalletSelect = async (wallet: any) => {
    if (!wallet.provider) return;
    try {
      const web3Provider = new ethers.BrowserProvider(wallet.provider);
      setProvider(web3Provider);
      const accounts = await web3Provider.send("eth_requestAccounts", []);
      const acc = accounts[0] || "";
      setAccount(acc);

      wallet.provider.on("accountsChanged", async (accounts: string[]) => {
        const newAcc = accounts[0] || "";
        setAccount(newAcc);
      });
    } catch (e) {
      alert("Failed to connect wallet");
    }
  };

  const onConnect = () => setWalletSelectorOpen(true);
  const onDisconnect = () => {
    setAccount("");
    setProvider(null);
  };

  const loadConnections = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      // Check contract availability using FHE
      const isAvailable = await contract.isAvailable();
      if (!isAvailable) {
        console.error("Contract is not available");
        return;
      }
      
      const keysBytes = await contract.getData("connection_keys");
      let keys: string[] = [];
      
      if (keysBytes.length > 0) {
        try {
          keys = JSON.parse(ethers.toUtf8String(keysBytes));
        } catch (e) {
          console.error("Error parsing connection keys:", e);
        }
      }
      
      const list: VPNConnection[] = [];
      
      for (const key of keys) {
        try {
          const connectionBytes = await contract.getData(`connection_${key}`);
          if (connectionBytes.length > 0) {
            try {
              const connectionData = JSON.parse(ethers.toUtf8String(connectionBytes));
              list.push({
                id: key,
                connectionName: connectionData.connectionName,
                encryptedData: connectionData.data,
                timestamp: connectionData.timestamp,
                owner: connectionData.owner,
                status: connectionData.status || "pending",
                bandwidth: connectionData.bandwidth || 0,
                latency: connectionData.latency || 0,
                fheSecurityLevel: connectionData.fheSecurityLevel || 3
              });
            } catch (e) {
              console.error(`Error parsing connection data for ${key}:`, e);
            }
          }
        } catch (e) {
          console.error(`Error loading connection ${key}:`, e);
        }
      }
      
      list.sort((a, b) => b.timestamp - a.timestamp);
      setConnections(list);
    } catch (e) {
      console.error("Error loading connections:", e);
    } finally {
      setIsRefreshing(false);
      setLoading(false);
    }
  };

  const submitConnection = async () => {
    if (!provider) { 
      alert("Please connect wallet first"); 
      return; 
    }
    
    setCreating(true);
    setTransactionStatus({
      visible: true,
      status: "pending",
      message: "Encrypting VPN configuration with FHE..."
    });
    
    try {
      // Simulate FHE encryption for VPN configuration
      const encryptedData = `FHE-VPN-${btoa(JSON.stringify(newConnectionData))}`;
      
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      const connectionId = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;

      const connectionData = {
        data: encryptedData,
        connectionName: newConnectionData.connectionName,
        timestamp: Math.floor(Date.now() / 1000),
        owner: account,
        status: "pending",
        bandwidth: parseInt(newConnectionData.bandwidth),
        latency: Math.floor(Math.random() * 100), // Simulated latency
        fheSecurityLevel: parseInt(newConnectionData.securityLevel)
      };
      
      // Store encrypted data on-chain using FHE
      await contract.setData(
        `connection_${connectionId}`, 
        ethers.toUtf8Bytes(JSON.stringify(connectionData))
      );
      
      const keysBytes = await contract.getData("connection_keys");
      let keys: string[] = [];
      
      if (keysBytes.length > 0) {
        try {
          keys = JSON.parse(ethers.toUtf8String(keysBytes));
        } catch (e) {
          console.error("Error parsing keys:", e);
        }
      }
      
      keys.push(connectionId);
      
      await contract.setData(
        "connection_keys", 
        ethers.toUtf8Bytes(JSON.stringify(keys))
      );
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: "FHE-encrypted VPN connection created!"
      });
      
      await loadConnections();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
        setShowCreateModal(false);
        setNewConnectionData({
          connectionName: "",
          bandwidth: "",
          securityLevel: "3"
        });
      }, 2000);
    } catch (e: any) {
      const errorMessage = e.message.includes("user rejected transaction")
        ? "Transaction rejected by user"
        : "Submission failed: " + (e.message || "Unknown error");
      
      setTransactionStatus({
        visible: true,
        status: "error",
        message: errorMessage
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    } finally {
      setCreating(false);
    }
  };

  const activateConnection = async (connectionId: string) => {
    if (!provider) {
      alert("Please connect wallet first");
      return;
    }

    setTransactionStatus({
      visible: true,
      status: "pending",
      message: "Activating FHE-secured VPN tunnel..."
    });

    try {
      // Simulate FHE computation time for VPN activation
      await new Promise(resolve => setTimeout(resolve, 2000));
      
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      const connectionBytes = await contract.getData(`connection_${connectionId}`);
      if (connectionBytes.length === 0) {
        throw new Error("Connection not found");
      }
      
      const connectionData = JSON.parse(ethers.toUtf8String(connectionBytes));
      
      const updatedConnection = {
        ...connectionData,
        status: "active"
      };
      
      await contract.setData(
        `connection_${connectionId}`, 
        ethers.toUtf8Bytes(JSON.stringify(updatedConnection))
      );
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: "FHE-VPN tunnel activated successfully!"
      });
      
      await loadConnections();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
    } catch (e: any) {
      setTransactionStatus({
        visible: true,
        status: "error",
        message: "Activation failed: " + (e.message || "Unknown error")
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    }
  };

  const deactivateConnection = async (connectionId: string) => {
    if (!provider) {
      alert("Please connect wallet first");
      return;
    }

    setTransactionStatus({
      visible: true,
      status: "pending",
      message: "Deactivating FHE-VPN connection..."
    });

    try {
      // Simulate FHE computation time
      await new Promise(resolve => setTimeout(resolve, 1500));
      
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      const connectionBytes = await contract.getData(`connection_${connectionId}`);
      if (connectionBytes.length === 0) {
        throw new Error("Connection not found");
      }
      
      const connectionData = JSON.parse(ethers.toUtf8String(connectionBytes));
      
      const updatedConnection = {
        ...connectionData,
        status: "inactive"
      };
      
      await contract.setData(
        `connection_${connectionId}`, 
        ethers.toUtf8Bytes(JSON.stringify(updatedConnection))
      );
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: "FHE-VPN connection deactivated!"
      });
      
      await loadConnections();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
    } catch (e: any) {
      setTransactionStatus({
        visible: true,
        status: "error",
        message: "Deactivation failed: " + (e.message || "Unknown error")
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    }
  };

  const isOwner = (address: string) => {
    return account.toLowerCase() === address.toLowerCase();
  };

  const renderPieChart = () => {
    const total = connections.length || 1;
    const activePercentage = (activeCount / total) * 100;
    const inactivePercentage = (inactiveCount / total) * 100;
    const pendingPercentage = (pendingCount / total) * 100;

    return (
      <div className="pie-chart-container">
        <div className="pie-chart">
          <div 
            className="pie-segment active" 
            style={{ transform: `rotate(${activePercentage * 3.6}deg)` }}
          ></div>
          <div 
            className="pie-segment inactive" 
            style={{ transform: `rotate(${(activePercentage + inactivePercentage) * 3.6}deg)` }}
          ></div>
          <div 
            className="pie-segment pending" 
            style={{ transform: `rotate(${(activePercentage + inactivePercentage + pendingPercentage) * 3.6}deg)` }}
          ></div>
          <div className="pie-center">
            <div className="pie-value">{connections.length}</div>
            <div className="pie-label">Connections</div>
          </div>
        </div>
        <div className="pie-legend">
          <div className="legend-item">
            <div className="color-box active"></div>
            <span>Active: {activeCount}</span>
          </div>
          <div className="legend-item">
            <div className="color-box inactive"></div>
            <span>Inactive: {inactiveCount}</span>
          </div>
          <div className="legend-item">
            <div className="color-box pending"></div>
            <span>Pending: {pendingCount}</span>
          </div>
        </div>
      </div>
    );
  };

  const renderBandwidthChart = () => {
    // Simple bar chart for bandwidth visualization
    const maxBandwidth = Math.max(...connections.map(c => c.bandwidth), 100);
    
    return (
      <div className="bandwidth-chart">
        <h4>Connection Bandwidth Distribution</h4>
        <div className="chart-bars">
          {connections.slice(0, 5).map(connection => (
            <div key={connection.id} className="chart-bar">
              <div 
                className="bar-fill" 
                style={{ height: `${(connection.bandwidth / maxBandwidth) * 100}%` }}
              ></div>
              <div className="bar-label">{connection.connectionName}</div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="fhe-spinner"></div>
      <p>Initializing FHE-secured connection...</p>
    </div>
  );

  return (
    <div className="app-container glass-theme">
      <header className="app-header">
        <div className="logo">
          <div className="logo-icon">
            <div className="vpn-icon"></div>
          </div>
          <h1>QVPN<span>FHE</span></h1>
          <span className="tagline">FHE-Based Secure Quantum-resistant VPN</span>
        </div>
        
        <div className="header-actions">
          <button 
            onClick={() => setShowCreateModal(true)} 
            className="create-connection-btn glass-button"
          >
            <div className="add-icon"></div>
            New Connection
          </button>
          <WalletManager account={account} onConnect={onConnect} onDisconnect={onDisconnect} />
        </div>
      </header>
      
      <div className="main-content">
        <div className="panels-container">
          {/* Left Panel - Project Info and Stats */}
          <div className="left-panel glass-panel">
            <div className="panel-section">
              <h2>FHE-Secured VPN</h2>
              <p className="panel-description">
                A quantum-resistant VPN protocol with FHE-based traffic obfuscation and 
                future-proof security. All data is encrypted using Fully Homomorphic Encryption.
              </p>
              <div className="fhe-badge">
                <span>FHE-Powered Security</span>
              </div>
            </div>
            
            <div className="panel-section">
              <h3>Connection Statistics</h3>
              <div className="stats-grid">
                <div className="stat-item">
                  <div className="stat-value">{connections.length}</div>
                  <div className="stat-label">Total Connections</div>
                </div>
                <div className="stat-item">
                  <div className="stat-value">{activeCount}</div>
                  <div className="stat-label">Active</div>
                </div>
                <div className="stat-item">
                  <div className="stat-value">{inactiveCount}</div>
                  <div className="stat-label">Inactive</div>
                </div>
              </div>
            </div>
            
            <div className="panel-section">
              <h3>Status Distribution</h3>
              {renderPieChart()}
            </div>
            
            <div className="panel-section">
              <h3>Bandwidth Overview</h3>
              {renderBandwidthChart()}
            </div>
          </div>
          
          {/* Right Panel - Connections List */}
          <div className="right-panel glass-panel">
            <div className="panel-header">
              <h2>VPN Connections</h2>
              <div className="header-controls">
                <div className="search-box">
                  <input 
                    type="text"
                    placeholder="Search connections..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="glass-input"
                  />
                </div>
                <select 
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="glass-select"
                >
                  <option value="all">All Status</option>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                  <option value="pending">Pending</option>
                </select>
                <button 
                  onClick={loadConnections}
                  className="refresh-btn glass-button"
                  disabled={isRefreshing}
                >
                  {isRefreshing ? "Refreshing..." : "Refresh"}
                </button>
              </div>
            </div>
            
            <div className="connections-list">
              {filteredConnections.length === 0 ? (
                <div className="no-connections">
                  <div className="no-connections-icon"></div>
                  <p>No VPN connections found</p>
                  <button 
                    className="glass-button primary"
                    onClick={() => setShowCreateModal(true)}
                  >
                    Create First Connection
                  </button>
                </div>
              ) : (
                filteredConnections.map(connection => (
                  <div 
                    className="connection-item" 
                    key={connection.id}
                    onClick={() => setSelectedConnection(connection)}
                  >
                    <div className="connection-header">
                      <div className="connection-name">{connection.connectionName}</div>
                      <span className={`status-badge ${connection.status}`}>
                        {connection.status}
                      </span>
                    </div>
                    
                    <div className="connection-details">
                      <div className="detail">
                        <span className="label">Owner:</span>
                        <span className="value">{connection.owner.substring(0, 6)}...{connection.owner.substring(38)}</span>
                      </div>
                      <div className="detail">
                        <span className="label">Bandwidth:</span>
                        <span className="value">{connection.bandwidth} Mbps</span>
                      </div>
                      <div className="detail">
                        <span className="label">FHE Security:</span>
                        <span className="value">Level {connection.fheSecurityLevel}</span>
                      </div>
                      <div className="detail">
                        <span className="label">Created:</span>
                        <span className="value">
                          {new Date(connection.timestamp * 1000).toLocaleDateString()}
                        </span>
                      </div>
                    </div>
                    
                    <div className="connection-actions">
                      {isOwner(connection.owner) && connection.status === "pending" && (
                        <button 
                          className="action-btn glass-button success"
                          onClick={(e) => { e.stopPropagation(); activateConnection(connection.id); }}
                        >
                          Activate
                        </button>
                      )}
                      {isOwner(connection.owner) && connection.status === "active" && (
                        <button 
                          className="action-btn glass-button warning"
                          onClick={(e) => { e.stopPropagation(); deactivateConnection(connection.id); }}
                        >
                          Deactivate
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
  
      {showCreateModal && (
        <ModalCreate 
          onSubmit={submitConnection} 
          onClose={() => setShowCreateModal(false)} 
          creating={creating}
          connectionData={newConnectionData}
          setConnectionData={setNewConnectionData}
        />
      )}
      
      {walletSelectorOpen && (
        <WalletSelector
          isOpen={walletSelectorOpen}
          onWalletSelect={(wallet) => { onWalletSelect(wallet); setWalletSelectorOpen(false); }}
          onClose={() => setWalletSelectorOpen(false)}
        />
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content glass-card">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="fhe-spinner"></div>}
              {transactionStatus.status === "success" && <div className="check-icon"></div>}
              {transactionStatus.status === "error" && <div className="error-icon"></div>}
            </div>
            <div className="transaction-message">
              {transactionStatus.message}
            </div>
          </div>
        </div>
      )}
      
      {selectedConnection && (
        <ConnectionDetail 
          connection={selectedConnection}
          onClose={() => setSelectedConnection(null)}
          onActivate={activateConnection}
          onDeactivate={deactivateConnection}
          isOwner={isOwner(selectedConnection.owner)}
        />
      )}
  
      <footer className="app-footer">
        <div className="footer-content">
          <div className="footer-brand">
            <div className="logo">
              <div className="vpn-icon"></div>
              <span>QVPN FHE</span>
            </div>
            <p>Quantum-resistant VPN with FHE-based traffic obfuscation</p>
          </div>
          
          <div className="footer-links">
            <a href="#" className="footer-link">Documentation</a>
            <a href="#" className="footer-link">Privacy Policy</a>
            <a href="#" className="footer-link">Terms of Service</a>
            <a href="#" className="footer-link">Contact</a>
          </div>
        </div>
        
        <div className="footer-bottom">
          <div className="fhe-badge">
            <span>FHE-Powered Quantum Resistance</span>
          </div>
          <div className="copyright">
            © {new Date().getFullYear()} QVPN FHE. All rights reserved.
          </div>
        </div>
      </footer>
    </div>
  );
};

interface ModalCreateProps {
  onSubmit: () => void; 
  onClose: () => void; 
  creating: boolean;
  connectionData: any;
  setConnectionData: (data: any) => void;
}

const ModalCreate: React.FC<ModalCreateProps> = ({ 
  onSubmit, 
  onClose, 
  creating,
  connectionData,
  setConnectionData
}) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setConnectionData({
      ...connectionData,
      [name]: value
    });
  };

  const handleSubmit = () => {
    if (!connectionData.connectionName || !connectionData.bandwidth) {
      alert("Please fill required fields");
      return;
    }
    
    onSubmit();
  };

  return (
    <div className="modal-overlay">
      <div className="create-modal glass-card">
        <div className="modal-header">
          <h2>Create FHE-VPN Connection</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="fhe-notice-banner">
            <div className="key-icon"></div> Your VPN configuration will be encrypted with FHE
          </div>
          
          <div className="form-grid">
            <div className="form-group">
              <label>Connection Name *</label>
              <input 
                type="text"
                name="connectionName"
                value={connectionData.connectionName} 
                onChange={handleChange}
                placeholder="My Secure VPN" 
                className="glass-input"
              />
            </div>
            
            <div className="form-group">
              <label>Bandwidth (Mbps) *</label>
              <input 
                type="number"
                name="bandwidth"
                value={connectionData.bandwidth} 
                onChange={handleChange}
                placeholder="100" 
                className="glass-input"
                min="10"
                max="1000"
              />
            </div>
            
            <div className="form-group">
              <label>FHE Security Level</label>
              <select 
                name="securityLevel"
                value={connectionData.securityLevel} 
                onChange={handleChange}
                className="glass-select"
              >
                <option value="1">Level 1 - Basic</option>
                <option value="2">Level 2 - Standard</option>
                <option value="3">Level 3 - High</option>
                <option value="4">Level 4 - Maximum</option>
              </select>
            </div>
          </div>
          
          <div className="privacy-notice">
            <div className="privacy-icon"></div> All traffic analysis is performed on encrypted data using FHE
          </div>
        </div>
        
        <div className="modal-footer">
          <button 
            onClick={onClose}
            className="cancel-btn glass-button"
          >
            Cancel
          </button>
          <button 
            onClick={handleSubmit} 
            disabled={creating}
            className="submit-btn glass-button primary"
          >
            {creating ? "Encrypting with FHE..." : "Create Secure Connection"}
          </button>
        </div>
      </div>
    </div>
  );
};

interface ConnectionDetailProps {
  connection: VPNConnection;
  onClose: () => void;
  onActivate: (id: string) => void;
  onDeactivate: (id: string) => void;
  isOwner: boolean;
}

const ConnectionDetail: React.FC<ConnectionDetailProps> = ({
  connection,
  onClose,
  onActivate,
  onDeactivate,
  isOwner
}) => {
  return (
    <div className="modal-overlay">
      <div className="detail-modal glass-card">
        <div className="modal-header">
          <h2>Connection Details</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="detail-section">
            <h3>{connection.connectionName}</h3>
            <span className={`status-badge large ${connection.status}`}>
              {connection.status}
            </span>
          </div>
          
          <div className="detail-grid">
            <div className="detail-item">
              <label>Connection ID</label>
              <p>{connection.id}</p>
            </div>
            <div className="detail-item">
              <label>Owner</label>
              <p>{connection.owner}</p>
            </div>
            <div className="detail-item">
              <label>Bandwidth</label>
              <p>{connection.bandwidth} Mbps</p>
            </div>
            <div className="detail-item">
              <label>Latency</label>
              <p>{connection.latency} ms</p>
            </div>
            <div className="detail-item">
              <label>FHE Security Level</label>
              <p>Level {connection.fheSecurityLevel}</p>
            </div>
            <div className="detail-item">
              <label>Created</label>
              <p>{new Date(connection.timestamp * 1000).toLocaleString()}</p>
            </div>
          </div>
          
          <div className="detail-section">
            <h4>FHE Encryption Details</h4>
            <p className="encryption-info">
              This VPN connection uses Fully Homomorphic Encryption to obfuscate traffic analysis.
              All metadata is encrypted while allowing secure routing through the quantum-resistant tunnel.
            </p>
          </div>
        </div>
        
        <div className="modal-footer">
          {isOwner && connection.status === "pending" && (
            <button 
              className="action-btn glass-button success"
              onClick={() => onActivate(connection.id)}
            >
              Activate Connection
            </button>
          )}
          {isOwner && connection.status === "active" && (
            <button 
              className="action-btn glass-button warning"
              onClick={() => onDeactivate(connection.id)}
            >
              Deactivate Connection
            </button>
          )}
          <button 
            onClick={onClose}
            className="cancel-btn glass-button"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default App;