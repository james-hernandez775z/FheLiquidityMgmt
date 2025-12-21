import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { getContractReadOnly, getContractWithSigner } from "./components/useContract";
import "./App.css";
import { useAccount } from 'wagmi';
import { useFhevm, useEncrypt, useDecrypt } from '../fhevm-sdk/src';

interface PositionData {
  id: string;
  name: string;
  publicValue1: number;
  publicValue2: number;
  description: string;
  creator: string;
  timestamp: number;
  isVerified: boolean;
  decryptedValue: number;
  encryptedValueHandle?: string;
}

interface UserAction {
  timestamp: number;
  action: string;
  data: string;
}

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const [loading, setLoading] = useState(true);
  const [positions, setPositions] = useState<PositionData[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creatingPosition, setCreatingPosition] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ 
    visible: false, 
    status: "pending", 
    message: "" 
  });
  const [newPositionData, setNewPositionData] = useState({ 
    name: "", 
    privateAmount: "", 
    publicRange: "",
    description: "" 
  });
  const [selectedPosition, setSelectedPosition] = useState<PositionData | null>(null);
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [contractAddress, setContractAddress] = useState("");
  const [fhevmInitializing, setFhevmInitializing] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [userActions, setUserActions] = useState<UserAction[]>([]);
  const [showStats, setShowStats] = useState(true);
  const [showChart, setShowChart] = useState(true);

  const { status, initialize, isInitialized } = useFhevm();
  const { encrypt, isEncrypting } = useEncrypt();
  const { verifyDecryption, isDecrypting: fheIsDecrypting } = useDecrypt();

  useEffect(() => {
    const initFhevmAfterConnection = async () => {
      if (!isConnected) return;
      if (isInitialized || fhevmInitializing) return;
      
      try {
        setFhevmInitializing(true);
        await initialize();
      } catch (error) {
        console.error('Failed to initialize FHEVM:', error);
        setTransactionStatus({ 
          visible: true, 
          status: "error", 
          message: "FHEVM initialization failed" 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      } finally {
        setFhevmInitializing(false);
      }
    };

    initFhevmAfterConnection();
  }, [isConnected, isInitialized, initialize, fhevmInitializing]);

  useEffect(() => {
    const loadDataAndContract = async () => {
      try {
        await loadData();
        if (isConnected) {
          const contract = await getContractReadOnly();
          if (contract) setContractAddress(await contract.getAddress());
        }
      } catch (error) {
        console.error('Failed to load data:', error);
      } finally {
        setLoading(false);
      }
    };

    loadDataAndContract();
  }, [isConnected]);

  const loadData = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) {
        setPositions([]);
        return;
      }
      
      const businessIds = await contract.getAllBusinessIds();
      const positionsList: PositionData[] = [];
      
      for (const businessId of businessIds) {
        try {
          const businessData = await contract.getBusinessData(businessId);
          positionsList.push({
            id: businessId,
            name: businessData.name,
            publicValue1: Number(businessData.publicValue1) || 0,
            publicValue2: Number(businessData.publicValue2) || 0,
            description: businessData.description,
            creator: businessData.creator,
            timestamp: Number(businessData.timestamp),
            isVerified: businessData.isVerified,
            decryptedValue: Number(businessData.decryptedValue) || 0
          });
        } catch (e) {
          console.error('Error loading business data:', e);
        }
      }
      
      setPositions(positionsList);
    } catch (e) {
      console.error('Failed to load data:', e);
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Failed to load data" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      setPositions([]);
    } finally { 
      setIsRefreshing(false); 
    }
  };

  const handleCreateClick = () => {
    if (!isConnected) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Connect wallet to create" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    
    if (!isInitialized || fhevmInitializing) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM initializing" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    
    setShowCreateModal(true);
  };

  const createPosition = async () => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM not initialized" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    
    setCreatingPosition(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Creating position with FHE..." });
    
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("No contract");
      
      const privateAmount = parseInt(newPositionData.privateAmount) || 0;
      const businessId = `position-${Date.now()}`;
      
      const encryptedResult = await encrypt(contractAddress, address, privateAmount);
      
      const tx = await contract.createBusinessData(
        businessId,
        newPositionData.name,
        encryptedResult.encryptedData,
        encryptedResult.proof,
        parseInt(newPositionData.publicRange) || 0,
        0,
        newPositionData.description
      );
      
      setTransactionStatus({ visible: true, status: "pending", message: "Waiting for confirmation..." });
      await tx.wait();
      
      addUserAction("Created position", newPositionData.name);
      setTransactionStatus({ visible: true, status: "success", message: "Position created!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      
      await loadData();
      setShowCreateModal(false);
      setNewPositionData({ name: "", privateAmount: "", publicRange: "", description: "" });
    } catch (e: any) {
      const errorMessage = e.message?.includes("user rejected transaction") 
        ? "Transaction rejected" 
        : "Creation failed";
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setCreatingPosition(false); 
    }
  };

  const handleDecryptClick = async (position: PositionData) => {
    if (!isConnected) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Connect wallet to decrypt" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM not initialized" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    
    if (position.isVerified) {
      setTransactionStatus({ 
        visible: true, 
        status: "success", 
        message: "Already verified" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
      return;
    }
    
    setIsRefreshing(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Decrypting with FHE..." });
    
    try {
      const contractRead = await getContractReadOnly();
      const contractWrite = await getContractWithSigner();
      if (!contractRead || !contractWrite) return;
      
      const encryptedValueHandle = await contractRead.getEncryptedValue(position.id);
      
      const result = await verifyDecryption(
        [encryptedValueHandle],
        contractAddress,
        (abiEncodedClearValues: string, decryptionProof: string) => 
          contractWrite.verifyDecryption(position.id, abiEncodedClearValues, decryptionProof)
      );
      
      addUserAction("Decrypted position", position.name);
      setTransactionStatus({ visible: true, status: "success", message: "Decryption verified!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      
      await loadData();
    } catch (e: any) { 
      if (e.message?.includes("Data already verified")) {
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        await loadData();
        return;
      }
      
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Decryption failed" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setIsRefreshing(false); 
    }
  };

  const handleCheckAvailability = async () => {
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      const isAvailable = await contract.isAvailable();
      if (isAvailable) {
        addUserAction("Checked availability", "Contract is available");
        setTransactionStatus({ visible: true, status: "success", message: "Contract is available" });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
      }
    } catch (e) {
      console.error('Failed to check availability:', e);
    }
  };

  const filteredPositions = positions.filter(position =>
    position.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    position.description.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const addUserAction = (action: string, data: string) => {
    const newAction: UserAction = {
      timestamp: Date.now(),
      action,
      data
    };
    setUserActions(prev => [newAction, ...prev.slice(0, 9)]);
  };

  const statsData = {
    totalPositions: positions.length,
    verifiedPositions: positions.filter(p => p.isVerified).length,
    avgRange: positions.length > 0 
      ? positions.reduce((sum, p) => sum + p.publicValue1, 0) / positions.length 
      : 0,
    totalValue: positions.filter(p => p.isVerified)
      .reduce((sum, p) => sum + p.decryptedValue, 0)
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="fhe-spinner"></div>
      <p>Loading...</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo">
          <h1>FHE Liquidity Manager</h1>
          <p>Confidential Automated Liquidity Management</p>
        </div>
        
        <div className="header-actions">
          <button 
            onClick={handleCheckAvailability} 
            className="availability-btn"
          >
            Check Contract
          </button>
          <button 
            onClick={handleCreateClick} 
            className="create-btn"
          >
            + New Position
          </button>
          <div className="wallet-connect-wrapper">
            <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
          </div>
        </div>
      </header>

      <div className="main-content">
        <div className="left-panel">
          <div className="control-section">
            <div className="control-header">
              <h2>Control Panel</h2>
              <div className="control-buttons">
                <button 
                  onClick={loadData} 
                  className="refresh-btn"
                >
                  Refresh
                </button>
                <button 
                  onClick={() => setShowStats(!showStats)}
                  className="toggle-btn"
                >
                  {showStats ? "Hide Stats" : "Show Stats"}
                </button>
                <button 
                  onClick={() => setShowChart(!showChart)}
                  className="toggle-btn"
                >
                  {showChart ? "Hide Chart" : "Show Chart"}
                </button>
              </div>
            </div>

            {showStats && (
              <div className="stats-grid">
                <div className="stat-card neon-blue">
                  <div className="stat-icon">📊</div>
                  <div className="stat-content">
                    <div className="stat-label">Total Positions</div>
                    <div className="stat-value">{statsData.totalPositions}</div>
                  </div>
                </div>
                <div className="stat-card neon-purple">
                  <div className="stat-icon">🔐</div>
                  <div className="stat-content">
                    <div className="stat-label">Verified</div>
                    <div className="stat-value">{statsData.verifiedPositions}</div>
                  </div>
                </div>
                <div className="stat-card neon-pink">
                  <div className="stat-icon">📈</div>
                  <div className="stat-content">
                    <div className="stat-label">Avg Range</div>
                    <div className="stat-value">{statsData.avgRange.toFixed(1)}</div>
                  </div>
                </div>
                <div className="stat-card neon-green">
                  <div className="stat-icon">💰</div>
                  <div className="stat-content">
                    <div className="stat-label">Total Value</div>
                    <div className="stat-value">{statsData.totalValue}</div>
                  </div>
                </div>
              </div>
            )}

            {showChart && (
              <div className="chart-container">
                <div className="chart-header">
                  <h3>Position Distribution</h3>
                </div>
                <div className="chart-content">
                  {positions.length > 0 ? (
                    <div className="chart-bars">
                      {positions.slice(0, 5).map((pos, idx) => (
                        <div key={idx} className="chart-bar">
                          <div className="bar-label">{pos.name.substring(0, 10)}...</div>
                          <div className="bar-track">
                            <div 
                              className="bar-fill" 
                              style={{ width: `${Math.min(100, pos.publicValue1 * 10)}%` }}
                            >
                              <div className="bar-value">{pos.publicValue1}</div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="no-chart-data">No data available</div>
                  )}
                </div>
              </div>
            )}

            <div className="search-container">
              <input
                type="text"
                placeholder="Search positions..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="search-input"
              />
            </div>

            <div className="fhe-process">
              <h3>FHE Workflow</h3>
              <div className="process-steps">
                <div className="process-step">
                  <div className="step-number">1</div>
                  <div className="step-content">
                    <h4>Encrypt Position</h4>
                    <p>Liquidity data encrypted with FHE</p>
                  </div>
                </div>
                <div className="process-step">
                  <div className="step-number">2</div>
                  <div className="step-content">
                    <h4>On-chain Storage</h4>
                    <p>Encrypted data stored on blockchain</p>
                  </div>
                </div>
                <div className="process-step">
                  <div className="step-number">3</div>
                  <div className="step-content">
                    <h4>Privacy Compute</h4>
                    <p>Perform calculations on encrypted data</p>
                  </div>
                </div>
                <div className="process-step">
                  <div className="step-number">4</div>
                  <div className="step-content">
                    <h4>Selective Reveal</h4>
                    <p>Decrypt only when needed</p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="history-section">
            <h3>Recent Actions</h3>
            <div className="history-list">
              {userActions.length > 0 ? (
                userActions.map((action, idx) => (
                  <div key={idx} className="history-item">
                    <div className="history-time">
                      {new Date(action.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </div>
                    <div className="history-action">{action.action}</div>
                    <div className="history-data">{action.data}</div>
                  </div>
                ))
              ) : (
                <div className="no-history">No recent actions</div>
              )}
            </div>
          </div>
        </div>

        <div className="right-panel">
          <div className="positions-section">
            <div className="positions-header">
              <h2>Liquidity Positions</h2>
              <div className="positions-count">{positions.length} positions</div>
            </div>

            <div className="positions-list">
              {filteredPositions.length === 0 ? (
                <div className="no-positions">
                  <p>No liquidity positions found</p>
                  <button 
                    className="create-first-btn"
                    onClick={handleCreateClick}
                  >
                    Create First Position
                  </button>
                </div>
              ) : (
                filteredPositions.map((position) => (
                  <div 
                    className={`position-card ${position.isVerified ? 'verified' : 'encrypted'}`}
                    key={position.id}
                    onClick={() => {
                      setSelectedPosition(position);
                      setShowDetailModal(true);
                    }}
                  >
                    <div className="position-header">
                      <div className="position-name">{position.name}</div>
                      <div className={`position-status ${position.isVerified ? 'status-verified' : 'status-encrypted'}`}>
                        {position.isVerified ? '🔓 Verified' : '🔐 Encrypted'}
                      </div>
                    </div>
                    <div className="position-description">{position.description}</div>
                    <div className="position-details">
                      <div className="detail-item">
                        <span className="detail-label">Range:</span>
                        <span className="detail-value">{position.publicValue1}</span>
                      </div>
                      <div className="detail-item">
                        <span className="detail-label">Created:</span>
                        <span className="detail-value">
                          {new Date(position.timestamp * 1000).toLocaleDateString()}
                        </span>
                      </div>
                    </div>
                    <div className="position-footer">
                      <div className="position-creator">
                        {position.creator.substring(0, 6)}...{position.creator.substring(38)}
                      </div>
                      {!position.isVerified && isConnected && (
                        <button 
                          className="decrypt-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDecryptClick(position);
                          }}
                        >
                          Decrypt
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
        <div className="modal-overlay">
          <div className="create-modal">
            <div className="modal-header">
              <h2>Create New Position</h2>
              <button onClick={() => setShowCreateModal(false)} className="close-modal">&times;</button>
            </div>
            
            <div className="modal-body">
              <div className="fhe-notice">
                <strong>FHE Encryption</strong>
                <p>Position data will be encrypted with FHE</p>
              </div>
              
              <div className="form-group">
                <label>Position Name</label>
                <input 
                  type="text" 
                  value={newPositionData.name} 
                  onChange={(e) => setNewPositionData({...newPositionData, name: e.target.value})} 
                  placeholder="Enter position name..." 
                />
              </div>
              
              <div className="form-group">
                <label>Liquidity Amount (FHE Encrypted)</label>
                <input 
                  type="number" 
                  value={newPositionData.privateAmount} 
                  onChange={(e) => setNewPositionData({...newPositionData, privateAmount: e.target.value})} 
                  placeholder="Enter amount..." 
                  step="1"
                  min="0"
                />
                <div className="input-hint">Encrypted with FHE</div>
              </div>
              
              <div className="form-group">
                <label>Price Range (Public)</label>
                <input 
                  type="number" 
                  value={newPositionData.publicRange} 
                  onChange={(e) => setNewPositionData({...newPositionData, publicRange: e.target.value})} 
                  placeholder="Enter range..." 
                />
                <div className="input-hint">Public data</div>
              </div>
              
              <div className="form-group">
                <label>Description</label>
                <textarea 
                  value={newPositionData.description} 
                  onChange={(e) => setNewPositionData({...newPositionData, description: e.target.value})} 
                  placeholder="Enter description..." 
                  rows={3}
                />
              </div>
            </div>
            
            <div className="modal-footer">
              <button onClick={() => setShowCreateModal(false)} className="cancel-btn">Cancel</button>
              <button 
                onClick={createPosition} 
                disabled={creatingPosition || isEncrypting || !newPositionData.name || !newPositionData.privateAmount} 
                className="submit-btn"
              >
                {creatingPosition || isEncrypting ? "Creating..." : "Create Position"}
              </button>
            </div>
          </div>
        </div>
      )}

      {showDetailModal && selectedPosition && (
        <div className="modal-overlay">
          <div className="detail-modal">
            <div className="modal-header">
              <h2>Position Details</h2>
              <button onClick={() => setShowDetailModal(false)} className="close-modal">&times;</button>
            </div>
            
            <div className="modal-body">
              <div className="position-info">
                <div className="info-row">
                  <span className="info-label">Name:</span>
                  <span className="info-value">{selectedPosition.name}</span>
                </div>
                <div className="info-row">
                  <span className="info-label">Description:</span>
                  <span className="info-value">{selectedPosition.description}</span>
                </div>
                <div className="info-row">
                  <span className="info-label">Creator:</span>
                  <span className="info-value">{selectedPosition.creator}</span>
                </div>
                <div className="info-row">
                  <span className="info-label">Created:</span>
                  <span className="info-value">
                    {new Date(selectedPosition.timestamp * 1000).toLocaleString()}
                  </span>
                </div>
                <div className="info-row">
                  <span className="info-label">Price Range:</span>
                  <span className="info-value">{selectedPosition.publicValue1}</span>
                </div>
                <div className="info-row">
                  <span className="info-label">Status:</span>
                  <span className={`info-value ${selectedPosition.isVerified ? 'verified-text' : 'encrypted-text'}`}>
                    {selectedPosition.isVerified ? '🔓 Verified' : '🔐 Encrypted'}
                  </span>
                </div>
                {selectedPosition.isVerified && (
                  <div className="info-row">
                    <span className="info-label">Decrypted Value:</span>
                    <span className="info-value decrypted-value">
                      {selectedPosition.decryptedValue}
                    </span>
                  </div>
                )}
              </div>

              <div className="fhe-section">
                <h3>FHE Protection</h3>
                <div className="fhe-info">
                  <div className="fhe-icon">🔐</div>
                  <div className="fhe-content">
                    <p>This position uses FHE (Fully Homomorphic Encryption) to protect liquidity data.</p>
                    <p>Only the creator or authorized parties can decrypt and view the actual values.</p>
                    {!selectedPosition.isVerified && isConnected && (
                      <button 
                        className="decrypt-full-btn"
                        onClick={() => handleDecryptClick(selectedPosition)}
                        disabled={fhevmInitializing || fheIsDecrypting}
                      >
                        {fhevmInitializing || fheIsDecrypting ? "Decrypting..." : "Decrypt Position"}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
            
            <div className="modal-footer">
              <button onClick={() => setShowDetailModal(false)} className="close-btn">Close</button>
            </div>
          </div>
        </div>
      )}

      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="fhe-spinner"></div>}
              {transactionStatus.status === "success" && <div className="success-icon">✓</div>}
              {transactionStatus.status === "error" && <div className="error-icon">✗</div>}
            </div>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;