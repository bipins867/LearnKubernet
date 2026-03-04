# ⎈ Kubernetes Node.js App — Full Local Demo

A production-style Kubernetes setup running locally with **3 pods**, **auto-healing**, **auto-scaling**, **load balancing**, and a **live stats dashboard**.

---

## 📁 Project Structure

```
LearnKubernet/
├── app.js               ← Express server with pod identity + dashboard
├── package.json
├── Dockerfile
├── .dockerignore
├── setup.ps1            ← One-shot build + deploy script
└── k8s/
    ├── configmap.yaml   ← App config (env vars)
    ├── deployment.yaml  ← 3 replicas, probes (auto-healing, readiness)
    ├── service.yaml     ← NodePort + load balancing
    └── hpa.yaml         ← Auto-scaling (2–6 pods on CPU/memory)
```

---

## ✅ Prerequisites

| Tool           | Install                                          |
| -------------- | ------------------------------------------------ |
| Docker Desktop | https://www.docker.com/products/docker-desktop/  |
| Kubernetes     | Enable in Docker Desktop → Settings → Kubernetes |
| `kubectl`      | Included with Docker Desktop                     |
| Node.js 18+    | https://nodejs.org                               |

> **Docker Desktop users**: Go to **Settings → Kubernetes → Enable Kubernetes → Apply & Restart**

---

## 🚀 Quick Start (One Command)

```powershell
cd C:\Users\bipin\OneDrive\Desktop\LearnKubernet
.\setup.ps1
```

That's it! The script will:

1. Check prerequisites
2. Build the Docker image
3. Apply all Kubernetes manifests
4. Wait for pods to be healthy
5. Print all access URLs

---

## 🌐 Access URLs

| Endpoint      | URL                                  | Description                        |
| ------------- | ------------------------------------ | ---------------------------------- |
| Main          | http://localhost:30080/              | Returns pod name + identity (JSON) |
| Stats         | http://localhost:30080/stats         | Full pod statistics                |
| **Dashboard** | **http://localhost:30080/dashboard** | **Live web dashboard**             |
| Health        | http://localhost:30080/health        | Liveness probe endpoint            |
| Ready         | http://localhost:30080/ready         | Readiness probe endpoint           |
| Crash (demo)  | http://localhost:30080/crash         | Kills pod — watch K8s restart it   |

---

## 🔬 Testing Each Feature

### Load Balancing

```powershell
# Hit the service 10 times — notice DIFFERENT pod names each time
for ($i=0; $i -lt 10; $i++) {
  (Invoke-RestMethod http://localhost:30080/).pod.name
}
```

Expected output: different pod names rotating (e.g. `kube-node-app-5d9f-abc`, `kube-node-app-5d9f-xyz`, ...)

---

### Auto-Healing (Liveness Probe)

```powershell
# Delete a pod — K8s restarts it automatically within seconds
kubectl delete pod $(kubectl get pods -l app=kube-node-app -o name | Select-Object -First 1)

# Watch the pod restart
kubectl get pods -w
```

You'll see the pod transition: `Terminating → Pending → Running` within ~10 seconds.

**Or:** Open http://localhost:30080/crash in your browser — the pod will die and K8s will resurrect it.

---

### Auto-Scaling (HPA)

```powershell
# Watch HPA in action
kubectl get hpa -w

# Check current replica count
kubectl get deployment kube-node-app
```

The HPA scales pods between **2 and 6** based on CPU (>50%) and memory (>70%).

---

### Viewing All Pod Stats

```powershell
# Per-pod stats
kubectl top pods -l app=kube-node-app

# Get every pod's /stats JSON
kubectl get pods -l app=kube-node-app -o name | ForEach-Object {
  $pod = $_ -replace "pod/",""
  Write-Host "=== $pod ===" -ForegroundColor Cyan
  kubectl exec $pod -- wget -qO- http://localhost:3000/stats | ConvertFrom-Json | Select-Object -ExpandProperty requests
}
```

---

### Rolling Update (Zero Downtime Deploy)

```powershell
# Rebuild image with a change
docker build -t kube-node-app:latest .

# Trigger rolling update
kubectl rollout restart deployment/kube-node-app

# Watch pods rolling update one by one
kubectl rollout status deployment/kube-node-app
```

---

## 🛠 Useful Commands

```powershell
# See all pods and which node they're on
kubectl get pods -l app=kube-node-app -o wide

# Describe a pod (see probes, events, restart count)
kubectl describe pod <pod-name>

# Stream logs from all pods
kubectl logs -l app=kube-node-app -f

# Scale manually
kubectl scale deployment kube-node-app --replicas=5

# Check HPA status
kubectl get hpa kube-node-hpa

# Teardown everything
.\setup.ps1 -Teardown
```

---

## 🏗 Kubernetes Features Implemented

| Feature                    | How                                              |
| -------------------------- | ------------------------------------------------ |
| **Multi-pod (3 replicas)** | `deployment.yaml` → `replicas: 3`                |
| **Auto-healing**           | Liveness probe → K8s restarts crashed pods       |
| **Traffic control**        | Readiness probe → removes unhealthy pods from LB |
| **Slow-start protection**  | Startup probe → grace period for slow boots      |
| **Auto-scaling**           | HPA scales 2–6 replicas based on CPU/memory      |
| **Load balancing**         | NodePort Service distributes traffic round-robin |
| **Zero-downtime updates**  | RollingUpdate strategy (`maxUnavailable: 0`)     |
| **Pod identity**           | `POD_NAME` / `POD_IP` injected via Downward API  |
| **Config management**      | ConfigMap → env vars in all pods                 |
| **Live dashboard**         | `GET /dashboard` — polls each pod's `/stats`     |

---

## 🔍 How the Dashboard Works

The `/dashboard` route serves a single-page app that:

1. Polls `/stats` every 5 seconds via the Service (round-robin)
2. Accumulates per-pod data in memory (each refresh may hit a different pod)
3. Shows request counts, memory usage, pod IP, uptime per pod
4. Has a "Crash Pod" button to demo auto-healing live

Open **http://localhost:30080/dashboard** and watch pods appear as traffic is distributed.
